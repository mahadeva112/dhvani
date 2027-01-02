import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Select } from './Select';
import { SpeakerName } from './SpeakerName';
import { DubSpeakers } from './DubSpeakers';
import { createPortal } from 'react-dom';
import {
  AlignStartVertical,
  ArrowLeftRight,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowRightToLine,
  ArrowUp,
  Check,
  Clock,
  Eye,
  EyeOff,
  Rows3,
  ChevronDown,
  ChevronRight,
  AudioLines,
  CircleHelp,
  ClipboardPaste,
  Copy,
  CopyPlus,
  ArrowUpDown,
  Download,
  FileAudio,
  Music,
  Flag,
  ListChecks,
  FoldHorizontal,
  Headphones,
  History,
  Link2,
  Loader2,
  Lock,
  LockOpen,
  Magnet,
  Maximize2,
  Mic,
  Pencil,
  Plus,
  MoreHorizontal,
  Play,
  RotateCcw,
  ScanSearch,
  Scissors,
  ScissorsLineDashed,
  SlidersHorizontal,
  SquareSplitHorizontal,
  Trash2,
  TriangleAlert,
  Undo2,
  VolumeX,
  X,
  Minus,
  FoldVertical,
  UnfoldVertical,
  SlidersVertical,
  Spline,
  Metronome,
} from 'lucide-react';
import { PLAYHEAD_RED, Playhead, TimecodeField, TimelineGrid, TimelineRuler, formatTimecode, useEdgeAutoScroll, useTimelineZoom, useWindowPlayheads, wheelScroll } from './TimelineControls';
import { timecodeFps } from '../services/timecode';
import { bladeTime, type SnapMark } from '../services/clipEdit';
import { cutGrip, cutRun, meetAtCut, moveCut, partsBeside, pullEdge } from '../services/cutMove';
import { HeldAfter, type HeldRest } from './HeldAfter';
import { TrimLine, type TrimLineStore } from './TrimMode';
import { EdgeLight, TrimReach, TrimTip, useEdgePick, type TrimTold } from './TrimMarks';
import { edgeKey, litSide, pickEdge } from '../services/edgePick';

/** Video edit's playback keys, in its timecode's hover tip. */
const VIDEO_PLAY_KEYS = 'Space: play or pause · J ◀ K ■ L ▶ (again: 2×, 4×, 8×) · K + J/L or ← →: one frame · Shift + ← →: a second\nI / O: where the MP4 starts and ends · Alt + X: clear them';
import { MarkerFlags, MarkerLines, markerBeside, newMarker, sortMarkers } from './TimelineMarkers';
import type { TimelineNote } from '../types';
import { WindowWaveform, usePeaks, type PeakData } from './WindowWaveform';
import { PassageLane, useFarView, type FarView, type PassagePart } from './PassageLane';
import { TrackVolumeLine } from './TrackVolumeLine';
import { MusicFitWindow } from './MusicFitWindow';
import { fittedParts, type MusicFit } from '../services/musicFit';
import { partClock } from '../services/dubPart';
import { computePeaks, coversRange, decodedBuffer, drawCentreLine, drawPeaks, isStreamedAudio, oneWaveOf, wantsDetail, type WaveAudio } from '../services/waveform';
import { AudioMixer, type MixStrip } from './AudioEditPanels';
import { PlacesList, usePlayedState, type PlayedControl } from './PlayedBack';
import { landingOf, lineSaidAt, placeClock, type PlayedPlace } from '../services/playedPlaces';
import { scrubSoundOn, setScrubSound, useScrubSound } from '../services/scrubSound';
import type { CacheSpan } from '../services/renderCache';
import { CacheLine } from './CacheLine';
import { BeatLine } from './BeatLine';
import { useBeats } from './useBeats';
import type { BeatMark } from '../services/musicBeats';
import { DAVINCI_AUDIO, LINE_HUES, ORIGINAL_HUE, TRACK_TONES, clipColoursOf, hueOf, mixHex, type TrackTone, shadeOf, timelineClipOf, tintOf, withAlpha } from './lineColors';
import { readRange, readWaveAudio } from '../services/audioService';
import { floatWav } from '../services/backgroundStems';
import { copiedNow, fromElsewhere, setCopied, type CopiedPart, type CopiedStretch } from '../services/projectClipboard';
import { keepView, viewToRestore } from '../services/openProjects';
import type { CopyDesk } from './copyDesk';
import { alignTakeWords } from '../services/syncTakesService';
import { KeyHint, KeysWindow } from './KeysWindow';
import { hearOwnKeys, ownHint } from '../services/ownKeys';
import { dividerAt, fitTracks, roomForTracks, type FitTrack } from '../services/trackFit';
import { AUDIO_ACCEPT, MEDIA_DRAG_TYPE, droppedFiles, kindOf, trackOver } from '../services/timelineMedia';
import { moveVolumePoint, volumeDbAt, volumeDbAtY, volumeY, withVolumePoint, withoutVolumePoint, type VolumeKey } from '../services/volumeLine';
import { wordsInTakeRange, type TakeWord } from '../services/takeRange';
import { tightenPart, tightenLevelDb, quietSpans, closeUpParts, markExtraCuts, DEFAULT_TIGHTEN, DEFAULT_SPLIT, TRACK_SPLIT, type MorePauses, type TightenSettings } from '../services/tightenEdit';

const MORE_PAUSES_KEY = 'dhvani_more_pauses';
/** The More pauses choice last made in the Split at pauses panel; Normal with breaths until one is made. */
const readMorePauses = (): Pick<TightenSettings, 'more' | 'breaths'> => {
  try {
    const saved = JSON.parse(localStorage.getItem(MORE_PAUSES_KEY) || 'null') as { more?: unknown; breaths?: unknown } | null;
    const more: MorePauses = saved?.more === 'off' || saved?.more === 'strong' ? saved.more : 'normal';
    return { more, breaths: saved?.breaths !== false };
  } catch {
    return { more: 'normal', breaths: true };
  }
};
const rememberMorePauses = (value: { more: MorePauses; breaths: boolean }) => {
  try {
    localStorage.setItem(MORE_PAUSES_KEY, JSON.stringify(value));
  } catch {}
};
import type { SyncReport, SyncUnitReport } from '../services/syncService';
import {
  syncedParts,
  partLine,
  hasEdits,
  isEdited,
  isAudioClip,
  isClip,
  isOriginalClip,
  isTrackLane,
  MAX_EDIT_RATE,
  measureEdits,
  MIN_EDIT_RATE,
  MIN_PART_SECONDS,
  ORIGINAL_CLIP_PREFIX,
  originalLines,
  audioClipsOf,
  audioLines,
  AUDIO_CLIP_PREFIX,
  ORIGINAL_SPEAKER,
  trackLane,
  trackOfLane,
  type AudioFileInfo,
  type AudioTrack,
  partEnd,
  partLength,
  partsOf,
  partTime,
  DUB_LOCK,
  SyncBank,
  type SyncBankLine,
  SyncEditPart,
  SyncEdits,
  type SyncLineEdit,
} from '../services/syncEditService';
import { MAX_SPEAKER_DB, MIN_SPEAKER_DB, silencedSpeakers, type SpeakerMonitor } from '../services/speakerLevels';
import { drawTogether, sizeChanged } from './drawTogether';
import { HistoryMenu, type ProjectHistoryView } from './HistoryMenu';
import { SaveFault, SaveSlot, useToldSave } from './StableLabel';
import { PageScrollLock } from './usePageScrollLock';
import { useFresh } from './useFresh';
import { CenteredPanel } from './CenteredPanel';
import { flipView, isTrackShown, onlyTracks, shownTracks, withoutSight, withSight, type LaneKind, type TrackView, type ViewTrack } from '../services/trackView';
import { clipCount, duplicateTrack, emptyTracks, pickTracks, withoutTracks } from '../services/trackActions';
import { arrangePeaks } from '../services/waveform';
import { nextRun, playedOf, runAt, runEnd, runsEnd, soundRuns, type V1Runs } from '../services/v1Runs';
import { sentenceParts } from '../services/v1Arrange';
import { videoInsertClipKey } from '../services/videoInsertAudio';
import { rippleShifts } from '../services/rippleDelete';
import { BLADE_CURSOR, FADE_CURSOR, ROLL_CURSOR, TRIM_END_CURSOR, TRIM_START_CURSOR } from './trimCursors';

/** What a title tile dragged from Video edit's Titles page carries (TitlesPanel's TITLE_DRAG). */
const TITLE_DRAG_TYPE = 'application/x-dhvani-title';

/**
 * Edit timing: the synced dub's lines on a timeline under the original, to
 * move, trim, split, stretch, slip, fade, turn up or down and mute by hand
 * after Sync has placed them.
 *
 *   ruler     time; a click puts the playhead there, a drag scrubs it
 *   Original   the original's waveform, each line in its colour (locked);
 *              drag across it to pick a stretch, then drag the stretch down
 *              onto the dub (or Ctrl + C, Ctrl + V at the playhead): a clip of
 *              the original, all of it, snapped to its own time when dropped
 *              near it, heard over any line it lands on
 *   links      from each original line's start to where its dub line's first
 *              word now lands: upright is in sync
 *   dub        the lines as they will play, each part with its waveform as
 *              edited (gain, fades); where a drag starts on a line says what
 *              it does (see zoneAt), with no tool to pick first. A moved line
 *              goes anywhere, as in REAPER: over another line too, where the
 *              two play together and the lane shows red. With several
 *              speakers, one lane per speaker (and one for clips of the
 *              original), each with its level, mute and solo: a speaker's
 *              lines only make room for their own, so speakers may overlap
 *              as they do in the original
 *   script     what each line says, under where it plays
 *   overview   under the lanes, like a scrollbar: the whole dub, each line
 *              coloured by how it lands; the frame is the stretch on screen,
 *              and dragging it scrolls
 *
 * Edits are drawn while dragging and handed up (onChange) when the pointer
 * lets go, with a name for the history. Every edited line is locked: Sync
 * keeps it where it is when it runs again.
 */

export type SyncEditStatus = {
  state: 'ready' | 'pending' | 'rendering' | 'error';
  message?: string;
  /** Something to tell the user once, such as edits a sync had to drop. */
  notice?: string;
};

/** How close to a line's edge (px) a drag trims or stretches rather than moves. */
const EDGE_PX = 10;
/** With the Blade, a press moves the cut only past this many px: a hand that shakes still cuts where the line was. */
const BLADE_DRAG_PX = 4;

/** The band along a line's top (px) where its fade corners and gain are. */
const TOP_BAND_PX = 10;
/** The band along a line's top (px) where its round fade knobs can be caught. */
const FADE_BAND_PX = 18;
/** How close to a fade corner (px) a drag sets the fade. */
const CORNER_PX = 9;
/** Gain a vertical drag on a line's top edge changes per pixel. */
const DB_PER_PX = 0.25;
const MIN_GAIN_DB = -24;
const MAX_GAIN_DB = 12;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

const formatTime = (seconds: number) => {
  const t = Math.max(0, seconds || 0);
  const m = Math.floor(t / 60);
  return `${m}:${(t % 60).toFixed(3).padStart(6, '0')}`;
};
const formatShift = (seconds: number) => `${seconds >= 0 ? '+' : '−'}${Math.abs(seconds).toFixed(2)} s`;

/** Seconds into a line, as placed, where Sync took silence out of a pause: each cut is counted before the cuts ahead of it. */
const pauseJoins = (line: SyncBankLine, sampleRate: number): number[] => {
  let removed = 0;
  return line.cuts.map((cut) => {
    const at = (cut.start - removed) / sampleRate;
    removed += cut.end - cut.start;
    return at;
  });
};

/** What Sync took out of a line's pauses, for its tooltip. */
const pauseNote = (unit: SyncUnitReport | null | undefined) => {
  if (!unit || !(unit.pauseTrimmed > 0)) return '';
  const unmatched = unit.sourcePauseTrimmed ?? 0;
  const tightened = unit.silenceTightened ?? 0;
  return `
Pauses shortened by ${unit.pauseTrimmed.toFixed(2)} s${unmatched > 0 ? `, ${unmatched.toFixed(2)} s of it where the original doesn't pause` : ''}${
    tightened > 0 ? `${unmatched > 0 ? ' and' : ','} ${tightened.toFixed(2)} s of it silence tightened` : ''
  }`;
};

/** How a line lands, in the colours the sync report uses. */
const landing = (unit: SyncUnitReport | undefined, tolerance: number) => {
  if (!unit || unit.offset === null) return { label: 'silent', color: '#64748b', chip: 'bg-slate-700/40 text-slate-300' };
  const off = Math.abs(unit.offset);
  if (unit.inSync) return { label: 'in sync', color: '#34d399', chip: 'bg-emerald-500/15 text-emerald-300' };
  if (off <= tolerance * 2) return { label: unit.offset > 0 ? 'a little late' : 'a little early', color: '#fbbf24', chip: 'bg-amber-400/15 text-amber-300' };
  return { label: unit.offset > 0 ? 'late' : 'early', color: '#f87171', chip: 'bg-rose-500/15 text-rose-300' };
};

/** Pixels within which an edge snaps. */
const SNAP_PX = 8;
/** Video edit's zoom slider, all the way in: two or three frames on screen, the ruler still marking each (Ctrl + wheel goes closer). */
const SLIDER_MIN_SECONDS = 0.1;
/** Zooming out goes on past the whole timeline to this many times it, as DaVinci Resolve's does. */
const ZOOM_OUT_PAST = 4;

/** What an edge can snap to: an original line's start or end, another line's edge, or the playhead. */
type SnapKind = 'start' | 'end' | 'edge' | 'playhead' | 'beat';
type SnapTarget = { t: number; kind: SnapKind; label: string };
const ANY_SNAP: SnapKind[] = ['start', 'end', 'edge', 'playhead'];
/** A sound of the user's own lands on the beats too; the dub's lines keep to the speech. */
const snapsOf = (kinds: SnapKind[], clip: boolean): SnapKind[] => (clip ? [...kinds, 'beat'] : kinds);

/** Keeps a drag following the pointer outside the lane; a pointer already gone still drags over the lane. */
const capture = (e: React.PointerEvent<HTMLElement>) => {
  try {
    e.currentTarget.setPointerCapture(e.pointerId);
  } catch {
    // nothing to capture
  }
};

let partCounter = 0;
const newPartId = (key: string) => `${key}#${Date.now().toString(36)}${(partCounter++).toString(36)}`;

/** Sounds from files (music, effects) with clips coloured by line: a quiet grey, so only the lines have colour. The track's own colour is on its head. */
const FILE_HUE = '#8f949e';
/** The dub from afar with Clip colours = DaVinci green. */
const GREEN_TONE = { body: timelineClipOf(DAVINCI_AUDIO).body, wave: timelineClipOf(DAVINCI_AUDIO).wave };

/** One part on the dub lane, with the line it belongs to. */
type Chunk = {
  key: string;
  line: number;
  /** A clip rather than a line of the dub: of the original, or (with `file`) of a file on a track. */
  original: boolean;
  /** An audio clip on a track: the file it is cut from. */
  file?: Pick<AudioFileInfo, 'id' | 'name' | 'lineOf'>;
  unit: SyncUnitReport | undefined;
  unitIndex: number;
  part: SyncEditPart;
  /** The line's number, with a letter for each part once it is split. */
  label: string;
  /** With several speakers, the lane it is on: its speaker, or ORIGINAL_SPEAKER for a clip of the original. */
  lane: string;
  /** A clip of the original in place of a line of the dub (Use original): that line's key. */
  standsFor?: string;
};

/** With several speakers, how tall each speaker's lane is (px); a track's lane is as tall. */
const LANE_PX = 56;
/** The one dub lane, with one speaker: taller, as the lane the editing happens on. */
const DUB_LANE_PX = 72;
/** Edit timing's one Dub track with several speakers: room for two lines stacked where they play together. */
const ONE_DUB_LANE_PX = 96;
/** Edit timing's speakers: on one Dub track (the start) or a track each; kept on this computer. */
const SPEAKER_TRACKS_KEY = 'dhvani.editTiming.speakerTracks';
/** How the dub's lines are coloured with several speakers: 'line' (as the Original above) or 'speaker'. */
const DUB_COLOUR_KEY = 'dhvani.editTiming.dubColour';
/** Edit timing's Sync links row: 'on' shows it; hidden by default (Mock C). */
const SYNC_LINKS_KEY = 'dhvani.editTiming.syncLinks';
/** The Original's row, at its own size. */
const SOURCE_ROW_PX = 56;
/** How short and how tall a track can be dragged (px). */
const MIN_TRACK_PX = 30;
const MAX_TRACK_PX = 240;
/** Edit timing's tracks fill the window, so a hand-sized one may go taller than Video edit's. */
const MAX_EDIT_TRACK_PX = 600;
/** How tall the window's spare height may make Edit timing's tracks: the dub's one lane, each of several, the Original. */
const FILL_DUB_PX = 180;
const FILL_LANE_PX = 110;
const FILL_SOURCE_PX = 110;
/** What Edit timing's tracks keep of the window, however tall the page's top part: the ruler, the Original and the dub. */
const LANES_KEEP_PX = 158;
/** The key the Original's row keeps its height under, among the lanes' names (which never start with a NUL). */
const SOURCE_ROW_KEY = '\u0000source';
/** A track's header keeps only its name below SHOW_CONTROLS_PX, and its caption from SHOW_CAPTION_PX. */
const SHOW_CONTROLS_PX = 44;
const SHOW_CAPTION_PX = LANE_PX;
const clampTrackHeight = (px: number) => Math.round(clamp(px, MIN_TRACK_PX, MAX_TRACK_PX));
/** Video edit's sound tracks at their own size, as Resolve's: taller than its picture tracks. */
const VIDEO_EDIT_AUDIO_PX = 66;
/** Video edit's one Dub track with several speakers: room for two lines stacked. */
const VIDEO_EDIT_ONE_DUB_PX = 84;
/** Video edit's picture, caption and text tracks can be dragged thinner than a sound track (one line of name). */
const MIN_EXTRA_PX = 20;
/** Where a picture, caption or text lane keeps its height among the tracks' heights. */
const extraHeightKey = (laneKey: string) => `x:${laneKey}`;

const TIMELINE_VIEW_KEY = 'dhvani.videoEdit.timelineView';
/** Edit timing's own view choices (its clip colours), kept apart from Video edit's. */
const EDIT_TIMING_VIEW_KEY = 'dhvani.editTiming.timelineView';
/** Video edit: how tall the subtitle tracks' part was dragged (px); none, it is as tall as what is in it. */
const CAPTIONS_PART_KEY = 'dhvani.videoEdit.captionsHeight';
/** The least the divider under the subtitles leaves on either side of it (px). */
const MIN_CAPTIONS_PART_PX = 24;
const MIN_PICTURE_PART_PX = 36;
/** Where a project keeps how far the divider between the picture's tracks and the sound's was dragged, beside its tracks' heights. */
const DIVIDER_KEY = '\u0000divider';
/** The empty strip over the subtitle tracks and over the video tracks (index.css), and each divider's height, px. */
const PART_STRIP_PX = 12;
const DIVIDER_PX = 5;
/** Under the last sound track, for its height's grip: without it the part would scroll by that much. */
const SOUND_FOOT_PX = 4;
const VIDEO_END_GUTTER = 0.08;
/** Edit timing, on the whole track: a little room after the last clip, so its end is in sight. */
const TIMING_END_GUTTER = 0.04;
/**
 * How far past its last clip the timeline goes, as DaVinci Resolve's does:
 * a quarter of its length, at least a minute and at most ten (user, 2026-12-07).
 */
const timelineRunway = (end: number) => clamp(end * 0.25, 60, 600);

function readTimelineView(key = TIMELINE_VIEW_KEY): Record<string, unknown> {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) return saved;
  } catch {
    // The editor can still use the default view when storage is unavailable.
  }
  return {};
}

/**
 * The bottom edge of a track, as in REAPER and DaVinci Resolve: dragged up or
 * down it makes the track shorter or taller; double-clicked, the track goes
 * back to its own size. One sits under each track in the headers and one in
 * the lanes, at `top` (px) in its row; both light while either is pointed at.
 */
const HeightGrip: React.FC<{
  /** The track's height key, for Shift + wheel over the heads. */
  heightKey: string;
  top: number;
  /** At the foot of a row that clips what spills out: sits just above `top` instead of across it. */
  inside?: boolean;
  /** On the track's top edge (Video edit's picture, caption and text tracks, as Resolve's): drag up for taller. */
  atTop?: boolean;
  label: string;
  lit: boolean;
  onHover: (on: boolean) => void;
  onPress: (e: React.PointerEvent<HTMLDivElement>) => void;
  onMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onRelease: (e: React.PointerEvent<HTMLDivElement>) => void;
  onReset: () => void;
}> = ({ heightKey, top, inside = false, atTop = false, label, lit, onHover, onPress, onMove, onRelease, onReset }) => (
  <div
    data-height-key={heightKey}
    data-height-edge={atTop ? 'top' : 'bottom'}
    role="separator"
    aria-orientation="horizontal"
    aria-label={`${label}: height`}
    title={atTop ? `Drag up to make ${label} taller, down for shorter · double-click: back to its size` : `Drag to make ${label} taller or shorter · double-click: back to its size`}
    className={`absolute left-0 right-0 z-30 ${inside || atTop ? 'h-1.5' : 'h-2'} cursor-ns-resize touch-none`}
    style={{ top: atTop ? 0 : top - (inside ? 6 : 4) }}
    onPointerEnter={() => onHover(true)}
    onPointerLeave={() => onHover(false)}
    // The row's own handlers (pick, move, trim) never see a press here.
    onPointerDown={(e) => {
      e.stopPropagation();
      if (e.button !== 0) return;
      e.preventDefault();
      onPress(e);
    }}
    onPointerMove={(e) => {
      e.stopPropagation();
      onMove(e);
    }}
    onPointerUp={(e) => {
      e.stopPropagation();
      onRelease(e);
    }}
    onPointerCancel={(e) => {
      e.stopPropagation();
      onRelease(e);
    }}
    onDoubleClick={(e) => {
      e.stopPropagation();
      onReset();
    }}
    onClick={(e) => e.stopPropagation()}
    onContextMenu={(e) => e.stopPropagation()}
  >
    <span aria-hidden="true" className={`absolute left-0 right-0 ${atTop ? 'top-0' : inside ? 'bottom-0' : 'top-[3px]'} h-0.5 pointer-events-none`} />
  </div>
);

/** Edit timing's tracks of outside audio: their files, and each track's mute and solo, for listening. */
export interface AudioTrackLanes {
  timelineEnd?: number;
  tracks: AudioTrack[];
  files: Record<string, AudioFileInfo>;
  /** Each file decoded, to draw; a file still decoding draws without its wave. */
  buffers: Record<string, AudioBuffer>;
  monitor: Record<string, SpeakerMonitor>;
  onMonitor: (trackId: string, patch: Partial<SpeakerMonitor>) => void;
  /** Keeps dropped files with the project and returns them as read; a file that isn't audio is left out. */
  onImport: (files: File[]) => Promise<AudioFileInfo[]>;
}

/** Where a track's lane is: above the Original, above the dub, or under it (as tracks were at first). */
type TrackPlace = 'top' | 'aboveDub' | 'bottom';
const placeOf = (track: AudioTrack): TrackPlace => track.place ?? 'bottom';
const PLACES: TrackPlace[] = ['top', 'aboveDub', 'bottom'];
/** The rows lanes are drawn in: tracks above the Original, tracks above the dub, and the dub's own row (with the tracks under it). */
type LaneGroup = 'top' | 'mid' | 'main';
/** A track's slot: its place, and its index among the other tracks there. */
type Slot = { place: TrackPlace; index: number };
const sameSlot = (a: Slot, b: Slot) => a.place === b.place && a.index === b.index;
const GROUP_OF: Record<TrackPlace, LaneGroup> = { top: 'top', aboveDub: 'mid', bottom: 'main' };
const PLACE_WORDS: Record<TrackPlace, string> = { top: 'above the Original', aboveDub: 'above the dub', bottom: 'under the dub' };

/** Colours a new track takes in turn: away from the dub's indigo and the original's cyan. */
const TRACK_COLORS = ['#34d399', '#a3e635', '#fbbf24', '#fb7185', '#f472b6', '#2dd4bf', '#facc15', '#c084fc'];

/** The colours a track's menu offers, by name. */
const TINTS: [string, string][] = [
  ['#34d399', 'Green'], ['#2dd4bf', 'Teal'], ['#60a5fa', 'Blue'], ['#c084fc', 'Purple'],
  ['#f472b6', 'Pink'], ['#fb7185', 'Red'], ['#fb923c', 'Orange'], ['#facc15', 'Yellow'],
];
/** The heights a track's menu offers, as shares of its own size. */
const TRACK_SHARES: [string, string, number][] = [['Small', 'S', 0.6], ['Medium', 'M', 1], ['Large', 'L', 1.8]];

const newTrackId = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** Edit timing's lanes with several speakers: each speaker's colour, voice, level, mute and solo. */
export interface SpeakerLanes {
  colors: Record<string, string>;
  /** Who voices the speaker and how fast, under their name. */
  captions: Record<string, string>;
  /** Each speaker's level in dB, which the file is rendered with. */
  levels: Record<string, number>;
  /** Mute and solo, for listening only. */
  monitor: Record<string, SpeakerMonitor>;
  onLevel: (speaker: string, db: number) => void;
  onMonitor: (speaker: string, patch: Partial<SpeakerMonitor>) => void;
}

/** A line's edits replaced by `parts`. Anything edited is locked. A clip with no parts left is gone. */
const withParts = (edits: SyncEdits, key: string, parts: SyncEditPart[]): SyncEdits => {
  if (parts.length === 0 && isClip(key)) {
    const { [key]: _gone, ...rest } = edits;
    return rest;
  }
  // An audio clip keeps its file and track; a clip of the original the line it stands in for.
  const was = edits[key];
  return { ...edits, [key]: { ...(was?.audio && { audio: was.audio }), ...(was?.standsFor && { standsFor: was.standsFor }), parts, locked: true } };
};

/** The clips (of the original, and on tracks) in `edits`, to tell whether a drag changed any. */
const originalsOf = (edits: SyncEdits | null | undefined) => JSON.stringify(Object.entries(edits ?? {}).filter(([key]) => isClip(key)));

const sameEdits = (a: SyncEdits | null | undefined, b: SyncEdits | null | undefined) => a === b || (!hasEdits(a) && !hasEdits(b));

/** Height of the darker band along a clip's foot that carries its name. */
const NAME_BAND_PX = 16;
/** The name's band on a clip `px` tall: none on a thin one, where it would leave no room for the wave. */
const bandOf = (px: number) => (px >= 36 ? NAME_BAND_PX : 0);

/** A part's level at `at` seconds into it as played: its gain, and its fades at the ends. */
const levelAt = ({ from, to, rate, gainDb, fadeIn, fadeOut }: SyncEditPart) => {
  const length = (to - from) / rate;
  const gain = 10 ** (gainDb / 20);
  return (at: number) => {
    let level = gain;
    if (fadeIn > 0) level *= Math.min(1, at / fadeIn);
    if (fadeOut > 0) level *= Math.min(1, (length - at) / fadeOut);
    return level;
  };
};

/**
 * A part's waveform, as it will play: its stretch of the bank, with its gain
 * and fades. Drawn as a video editor's timeline draws audio: a pale wave in
 * the clip's own colour over its solid body, with a centre line and guides
 * at half height, above the name band.
 *
 * `shown` is the stretch of the part (in its own played seconds) to draw; the
 * canvas covers only that much of the clip. Zoomed far in, a clip is many
 * screens wide, and a canvas the whole clip wide would be too big to draw.
 */
const PartWave: React.FC<{
  data: PeakData | null;
  bankOffset: number;
  part: SyncEditPart;
  hue: string;
  shown?: { from: number; to: number };
  /** Video edit (Mock D, 2026-12-18): DaVinci's near-white wave over the clip's mid-tone body. */
  pale?: boolean;
}> = React.memo(({ data, bankOffset, part, hue, shown, pale = false }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState(0);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => sizeChanged(canvas) && setSize((n) => n + 1));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  const { from, to, rate, gainDb, fadeIn, fadeOut } = part;
  const length = (to - from) / rate;
  const a = shown ? Math.max(0, shown.from) : 0;
  const b = shown ? Math.min(length, shown.to) : length;
  /** Zoomed in past the finest blocks of a bank held as peaks: the samples it shows, read from the file. */
  const [detail, setDetail] = useState<PeakData | null>(null);
  // Before the frame is painted, so a part's canvas never shows its old stretch for a frame.
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    return drawTogether(canvas, (w, h) => {
      if (!w || !h || b <= a) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const top = 3;
      const height = h - bandOf(h) - 6;
      if (height <= 0) return;
      // The centre line and the half-height guides, faint, so silence still reads as part of the clip.
      const hair = 1 / dpr;
      const mid = top + height / 2;
      drawCentreLine(ctx, { x: 0, y: top, w, h: height, color: tintOf(hue, 0.6, 0.45) });
      ctx.fillStyle = tintOf(hue, 0.6, 0.22);
      ctx.fillRect(0, Math.round((mid - height / 4) * dpr) / dpr, w, hair);
      ctx.fillRect(0, Math.round((mid + height / 4) * dpr) / dpr, w, hair);
      if (!data || data.seconds <= 0) return;
      const level = levelAt({ from, to, rate, gainDb, fadeIn, fadeOut } as SyncEditPart);
      const start = bankOffset + from;
      const t0 = start + a * rate;
      const t1 = start + b * rate;
      let peaks = data;
      if (wantsDetail(data, t0, t1, w * dpr)) {
        if (coversRange(detail, t0, t1)) peaks = detail;
        else {
          // Drawn from the blocks meanwhile; a screen either side, so a short scroll needs no new read.
          const span = t1 - t0;
          void data.detail?.(t0 - span, t1 + span).then((d) => d && setDetail(d)).catch(() => {});
        }
      }
      drawPeaks(ctx, peaks, {
        x: 0,
        y: top,
        w,
        h: height,
        from: start + a * rate,
        to: start + b * rate,
        // The line's own colour, as bright as the Dub player draws it (user, 2026-12-12: the muted look read as faded).
        style: pale ? timelineClipOf(hue).wave : tintOf(hue, 0.82),
        // t is in the bank; the fades are in the part's own (played) time.
        gain: (t) => level((t - start) / rate),
      });
      // The fades, plain as REAPER's (2026-12-10): the faded end darkens, and a thin light line shows the ramp.
      const ceiling = 0;
      const bottom = h - bandOf(h);
      const x = (at: number) => ((at - a) / (b - a)) * w;
      const shade = (x0: number, x1: number) => {
        const fill = ctx.createLinearGradient(x0, 0, x1, 0);
        fill.addColorStop(0, 'rgba(5,6,10,0.72)');
        fill.addColorStop(1, 'rgba(5,6,10,0)');
        ctx.fillStyle = fill;
        ctx.fillRect(Math.min(x0, x1), ceiling, Math.abs(x1 - x0), bottom - ceiling);
      };
      const ramp = (x0: number, y0: number, x1: number, y1: number) => {
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        ctx.restore();
      };
      if (fadeIn > 0 && a < fadeIn) {
        shade(x(0), x(fadeIn));
        ramp(x(0), bottom, x(fadeIn), ceiling);
      }
      if (fadeOut > 0 && b > length - fadeOut) {
        shade(x(length), x(length - fadeOut));
        ramp(x(length - fadeOut), ceiling, x(length), bottom);
      }
    });
  }, [data, detail, bankOffset, from, to, rate, gainDb, fadeIn, fadeOut, hue, size, a, b, length, pale]);
  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className="absolute inset-y-0 h-full pointer-events-none"
      style={{ left: `${(a / length) * 100}%`, width: `${((b - a) / length) * 100}%` }}
    />
  );
});

type ClipBoxProps = {
  chunk: Chunk;
  /** The line it is cut from; undefined for a clip of the original. */
  line: SyncBankLine | undefined;
  rate: number;
  data: PeakData | null;
  bankOffset: number;
  left: number;
  width: number;
  /** With several lanes, the px top of its lane; undefined with one dub lane. */
  laneTop: number | undefined;
  /** How tall its lane is (px), with several lanes. */
  laneHeight?: number;
  hue: string;
  color: string;
  /** Lines coloured by line with several speakers: the speaker's colour, as a small square by the name. */
  speakerColor?: string;
  chosen: boolean;
  picked: boolean;
  silenced: boolean;
  locked: boolean;
  edited: boolean;
  details: boolean;
  /** What Split at pauses would cut; `extra` ones only More pauses found. */
  cuts: { from: number; to: number; extra?: boolean }[] | undefined;
  /** What a drag here does, lit on the part under the pointer or being dragged. */
  zone: string | null;
  /** Its edge that is picked or held, lit green. */
  light: 'start' | 'end' | null;
  /** Only that edge is picked, or a drag holds it: no outline round the whole part. */
  edgeOnly: boolean;
  /** Blade or range is on: no trim or fade handles. */
  tool: boolean;
  /** The stretch of the part (its own played seconds) near enough the view to draw; undefined for all of it. */
  shown?: { from: number; to: number };
  /** Video edit: the name on a band at the top and square corners, as Resolve; picked in amber. */
  pro?: boolean;
  /** Seen from afar its lane draws it (PassageLane): only its place, to pick, and what is lit or would be cut. */
  far?: boolean;
  /** A clip's or a line's volume line was changed (pack 6); undefined where they have none. */
  onVolume?: (chunk: Chunk, vol: VolumeKey[] | undefined) => void;
};

/**
 * A clip's volume line (pack 6), a dub line's too, as Resolve and REAPER draw it: a
 * yellow line over the wave, a point where the level was set. Alt + click
 * on the line adds a point, a point drags (along and up or down), a double
 * click takes it away. Shown once the clip has points, or picked or pointed at.
 */
const VolumeLine: React.FC<{ chunk: Chunk; length: number; show: boolean; top?: number; onVolume: (chunk: Chunk, vol: VolumeKey[] | undefined) => void }> = ({ chunk, length, show, top = 0, onVolume }) => {
  const { part } = chunk;
  const [draft, setDraft] = useState<VolumeKey[] | undefined | null>(null);
  const keys = draft === null ? part.vol : draft;
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ t: number; moved: boolean } | null>(null);
  if (!show && !keys?.length) return null;
  // File time ↔ share of the clip across.
  const shareOf = (t: number) => ((t - part.from) / part.rate) / Math.max(1e-6, length);
  const timeOf = (share: number) => part.from + share * length * part.rate;
  const at = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { share: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: e.clientY - r.top, h: r.height };
  };
  // The line as a path over the clip (0–100 both ways), held flat past its ends.
  const ts = [part.from, ...(keys ?? []).map((k) => k.t).filter((t) => t > part.from && t < part.to), part.to];
  const path = ts.map((t, n) => `${n === 0 ? 'M' : 'L'}${(shareOf(t) * 100).toFixed(3)} ${volumeY(volumeDbAt(keys, t), 100).toFixed(3)}`).join(' ');
  const hit = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.altKey || e.button !== 0 || !box.current) return;
    const { share, y, h } = at(e);
    const t = timeOf(share);
    // Only on the line (within 6 px): elsewhere Alt + drag copies the clip, as always.
    if (Math.abs(volumeY(volumeDbAt(keys, t), h) - y) > 6) return;
    e.stopPropagation();
    e.preventDefault();
    const next = withVolumePoint(keys, t, volumeDbAt(keys, t));
    setDraft(next);
    drag.current = { t: Math.round(t * 1000) / 1000, moved: true };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !box.current) return;
    const { share, y, h } = at(e);
    const to = timeOf(share);
    const next = moveVolumePoint(keys, d.t, to, volumeDbAtY(y, h));
    const landed = next?.find((k) => Math.abs(k.t - to) < 0.01) ?? next?.reduce((a, b) => (Math.abs(b.t - to) < Math.abs(a.t - to) ? b : a));
    d.t = landed?.t ?? d.t;
    d.moved = true;
    setDraft(next);
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved && draft !== null) onVolume(chunk, draft);
    setDraft(null);
  };
  return (
    // Over the whole clip; the name band is at the foot.
    <div ref={box} className="absolute inset-x-0 bottom-0 z-[3]" style={{ pointerEvents: 'none', top }}>
      <div className="absolute inset-0" style={{ pointerEvents: 'auto', background: 'transparent' }} onPointerDownCapture={hit} onPointerMove={move} onPointerUp={up} onLostPointerCapture={up} />
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true">
        <path d={path} fill="none" stroke="#fde047" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      </svg>
      {(keys ?? [])
        .filter((k) => k.t >= part.from - 1e-6 && k.t <= part.to + 1e-6)
        .map((k) => (
          <span
            key={k.t}
            role="button"
            aria-label={`Volume point ${k.db > 0 ? '+' : ''}${k.db.toFixed(1)} dB`}
            title={`${k.db > 0 ? '+' : ''}${k.db.toFixed(1)} dB · drag to move · double-click to take it away`}
            className="absolute w-[9px] h-[9px] -ml-[4.5px] -mt-[4.5px] rounded-full bg-yellow-300 border border-yellow-900 cursor-move touch-none"
            style={{ left: `${shareOf(k.t) * 100}%`, top: `${volumeY(k.db, 100)}%`, pointerEvents: 'auto' }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              e.preventDefault();
              drag.current = { t: k.t, moved: false };
              setDraft(keys);
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={move}
            onPointerUp={up}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onVolume(chunk, withoutVolumePoint(keys, k.t));
            }}
          />
        ))}
    </div>
  );
};

/** Two parts with the same fields draw the same, whichever object holds them. */
const samePart = (a: SyncEditPart, b: SyncEditPart) =>
  a === b ||
  (a.id === b.id && a.start === b.start && a.from === b.from && a.to === b.to && a.rate === b.rate &&
    a.gainDb === b.gainDb && a.fadeIn === b.fadeIn && a.fadeOut === b.fadeOut && a.muted === b.muted && a.vol === b.vol);

/**
 * One part on the dub lane. Drawn again only when something it shows
 * changed, so a drag redraws the part being dragged and leaves the rest.
 */
const ClipBox = React.memo<ClipBoxProps>(
  ({ chunk, line, rate, data, bankOffset, left, width, laneTop, laneHeight = LANE_PX, hue, color, speakerColor, chosen, picked, silenced, locked, edited, details, cuts, zone, light, edgeOnly, tool, shown, pro = false, far = false, onVolume }) => {
    const { part } = chunk;
    const length = partLength(part);
    const showDetails = details || chosen || picked;
    const offset = chunk.unit?.offset;
    const showOffset = showDetails && offset != null && line && part.from <= line.lead + 1e-6;
    const tags = showDetails && [part.rate !== 1 && `${Math.round(part.rate * 100)}%`, part.gainDb !== 0 && `${part.gainDb > 0 ? '+' : ''}${part.gainDb.toFixed(1)} dB`].filter(Boolean).join(' · ');
    const lit = (picked || zone !== null) && !tool;
    const band = bandOf(laneHeight - 10);
    /** Split at pauses / Tighten silences: what would be cut, or where it splits. */
    const cutMarks = cuts?.map((cut) => (
      <span
        key={cut.from}
        aria-hidden="true"
        className={`absolute top-0 bottom-0 pointer-events-none ${
          cut.extra
            ? cut.to > cut.from ? 'bg-violet-500/45 border-x border-violet-300/70' : 'w-0.5 -ml-px bg-violet-400'
            : cut.to > cut.from ? 'bg-rose-500/45 border-x border-rose-300/70' : 'w-0.5 -ml-px bg-rose-400'
        }`}
        style={{ left: `${(((cut.from - part.from) / part.rate) / length) * 100}%`, ...(cut.to > cut.from && { width: `${(((cut.to - cut.from) / part.rate) / length) * 100}%` }) }}
      />
    ));
    // Trim lights an edge white, stretch indigo, and a cut both parts move together teal.
    const edgeClass = (side: 'Left' | 'Right') =>
      `absolute top-0 bottom-0 w-[3px] pointer-events-none ${
        zone === `roll${side}` ? 'bg-teal-300' : zone === `stretch${side}` ? 'bg-indigo-300' : zone === `trim${side}` ? 'bg-slate-100' : 'bg-slate-100/25'
      }`;
    if (far)
      return (
        <div
          data-part={part.id}
          className={`absolute ${laneTop !== undefined ? '' : 'top-1.5 bottom-1.5'} rounded-[1px] ${
            chosen ? 'min-w-[3px] bg-white/45 z-10' : picked ? 'bg-white/30 z-10' : zone !== null ? 'min-w-[3px] bg-white/30 z-10' : ''
          }`}
          style={{ ...(laneTop !== undefined && { top: laneTop, height: laneHeight - 10 }), left: `${left}%`, width: `${width}%` }}
        >
          {cutMarks}
        </div>
      );
    return (
      <div
        data-part={part.id}
        className={`absolute ${laneTop !== undefined ? '' : 'top-1.5 bottom-1.5'} ${pro ? 'rounded-[1px]' : 'rounded-[3px]'} border overflow-hidden ${chunk.original && !chunk.file ? 'border-dashed' : ''} ${part.muted || silenced ? 'opacity-35' : ''} ${
          pro ? ((chosen || picked) && !edgeOnly ? 'outline outline-1 -outline-offset-1 outline-white z-10' : light ? 'z-10' : '') : chosen ? 'ring-2 ring-slate-100 z-10' : picked ? 'ring-2 ring-indigo-300 z-10' : ''
        }`}
        style={{
          ...(laneTop !== undefined && { top: laneTop, height: laneHeight - 10 }),
          left: `${left}%`,
          width: `${width}%`,
          // Video edit and Edit timing: a dark ground in the line's colour under its bright wave, as the Dub player has it, and a near-black hairline.
          // backgroundColor, not background: with backgroundImage beside it React warns, and a colour change could drop the muted stripes.
          backgroundColor: pro ? timelineClipOf(hue).body : shadeOf(hue, 0.5),
          borderColor: pro ? 'rgba(0,0,0,0.7)' : shadeOf(hue, 0.3),
          backgroundImage: part.muted ? 'repeating-linear-gradient(135deg, rgba(148,163,184,0.18) 0 4px, transparent 4px 8px)' : undefined,
        }}
        // Video edit names nothing on hover: the pointer's shape says what a drag does.
        title={
          pro
            ? undefined
            : chunk.file
            ? `${chunk.file.name}: ${formatTime(part.from)} to ${formatTime(part.to)} of the file`
            : chunk.original
            ? `Clip ${chunk.label}: the original from ${formatTime(part.from)} to ${formatTime(part.to)}`
            : `Line ${chunk.label}${chunk.unit?.text ? `: ${chunk.unit.text}` : ''}${pauseNote(chunk.unit)}`
        }
      >
        <PartWave data={data} bankOffset={bankOffset} part={part} hue={hue} shown={shown} pale={pro} />
        {onVolume && !tool && <VolumeLine chunk={chunk} length={length} show={chosen || picked || (Boolean(chunk.file) && zone !== null)} top={0} onVolume={onVolume} />}
        {/* Video edit: the clip's level as a thin line across it, under the pointer or picked, as DaVinci's; drag it up or down */}
        {pro && lit && !part.vol?.length && (
          <span
            aria-hidden="true"
            className={`absolute inset-x-0 pointer-events-none ${zone === 'gain' ? 'h-[2px] bg-sky-300' : 'h-px bg-white/80'}`}
            style={{ top: `calc(3px + (100% - ${band + 6}px) * ${volumeY(part.gainDb, 1).toFixed(4)})` }}
          />
        )}
        {/* The name along the foot, as DaVinci's clips (Video edit, Mock D 2026-12-18): number · what is said, cut off with … */}
        {band > 0 && <span
          className={`absolute inset-x-0 bottom-0 ${pro ? 'text-[11px] px-1.5 leading-[16px]' : 'text-[10.5px] px-1 leading-none'} flex items-center gap-1 overflow-hidden whitespace-nowrap font-medium pointer-events-none`}
          // Always white: the band is a dark shade of the line's colour in either theme (Light turns text-white black).
          style={{ height: NAME_BAND_PX, background: pro ? timelineClipOf(hue).band : shadeOf(hue, 0.38), color: 'rgba(255,255,255,0.92)' }}
        >
          {!pro && <span className="w-1.5 h-1.5 rounded-full" style={{ background: color }} />}
          {!pro && speakerColor && <span className="w-2 h-2 rounded-[2px] shrink-0 ring-1 ring-black/50" style={{ background: speakerColor }} />}
          {pro && !chunk.original && !chunk.file && chunk.unit?.text ? <span className="truncate">{chunk.label} · {chunk.unit.text}</span> : pro && chunk.file ? <span className="truncate">{chunk.file.name}</span> : chunk.label}
          {showOffset && <span className="font-mono font-normal text-slate-300">{formatShift(offset)}</span>}
          {tags && <span className="font-normal text-slate-300">· {tags}</span>}
          {locked && <Lock className="w-2.5 h-2.5 text-slate-300" aria-label="Locked" />}
          {part.muted && <VolumeX className="w-3 h-3 text-slate-300" aria-label="Muted" />}
        </span>}
        {showDetails && edited && <span className="absolute right-1 top-1 w-1.5 h-1.5 rounded-full bg-amber-400 pointer-events-none" aria-hidden="true" />}
        {/* Where Sync took silence out of a pause: a tick at each join */}
        {line &&
          pauseJoins(line, rate)
            .filter((at) => at > part.from && at < part.to)
            .map((at) => (
              <span
                key={at}
                aria-hidden="true"
                className="absolute bottom-0 h-2 w-px bg-slate-100/70 pointer-events-none"
                style={{ left: `${(((at - part.from) / part.rate) / length) * 100}%` }}
              />
            ))}
        {cutMarks}
        {/* Fades, as REAPER's: no knob on the clip, the cursor shows it at a top corner; pointed at or dragged, a small plain label with its length */}
        {!tool && (['fadeIn', 'fadeOut'] as const).map((side) => {
          const value = part[side];
          if (!lit && value <= 0) return null;
          const hot = zone === side;
          const at = `${Math.min(50, (value / length) * 100)}%`;
          const centred = value > 0 ? (side === 'fadeIn' ? '-translate-x-1/2' : 'translate-x-1/2') : '';
          return (
            <React.Fragment key={side}>
              {/* Video edit: a small white handle at the top corner, at the fade's end, under the pointer or picked, as DaVinci's */}
              {pro && lit && (
                <span
                  aria-hidden="true"
                  className={`absolute top-[3px] w-[7px] h-[7px] rounded-[1px] pointer-events-none ${hot ? 'bg-sky-300' : 'bg-white/90'} ${centred}`}
                  style={{ [side === 'fadeIn' ? 'left' : 'right']: value > 0 ? at : 2 }}
                />
              )}
              {hot && (
                <span
                  aria-live="polite"
                  className={`absolute ${pro ? 'top-[12px]' : 'top-[3px]'} z-[2] px-1 rounded-[3px] bg-black/75 text-[10px] font-mono text-slate-100 whitespace-nowrap pointer-events-none ${centred}`}
                  style={{ [side === 'fadeIn' ? 'left' : 'right']: value > 0 ? at : 3 }}
                >
                  {value.toFixed(2)} s
                </span>
              )}
            </React.Fragment>
          );
        })}
        {/* What a drag here does: shown where the pointer is, and on the picked line */}
        {light && <EdgeLight side={light} />}
        {lit && (
          <>
            {/* Video edit and Audio edit: a trim is told by the pointer and by the edge it picks, as DaVinci's. */}
            {(!pro || zone === 'stretchLeft') && <span aria-hidden="true" className={`${edgeClass('Left')} left-0`} />}
            {(!pro || zone === 'stretchRight') && <span aria-hidden="true" className={`${edgeClass('Right')} right-0`} />}
            {zone === 'gain' && !pro && <span aria-hidden="true" className="absolute left-2 right-2 top-0 h-[3px] rounded-full bg-sky-300 pointer-events-none" />}
          </>
        )}
      </div>
    );
  },
  (a, b) => {
    for (const key of Object.keys(a) as (keyof ClipBoxProps)[]) {
      if (key === 'chunk') {
        const x = a.chunk;
        const y = b.chunk;
        if (x !== y && (x.label !== y.label || x.original !== y.original || x.unit !== y.unit || !samePart(x.part, y.part))) return false;
      } else if (key === 'shown') {
        if (a.shown?.from !== b.shown?.from || a.shown?.to !== b.shown?.to) return false;
      } else if (a[key] !== b[key]) return false;
    }
    return true;
  }
);

/**
 * The name, shortcut and a line on what it does, shown over an icon-only
 * button on hover or keyboard focus, like DaVinci's toolbars. Anchored to the
 * button's left edge so it never runs off the window; `up` opens it above, for
 * the row under the lanes.
 */
const ButtonTip: React.FC<{ label: string; shortcut?: string; hint?: string; up?: boolean }> = ({ label, shortcut, hint, up }) => (
  <span
    role="tooltip"
    className={`pointer-events-none absolute left-0 z-40 w-max max-w-[16rem] rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-left text-[11px] font-normal leading-snug text-slate-300 opacity-0 shadow-lg shadow-black/40 transition-opacity delay-300 group-hover:opacity-100 group-focus-visible:opacity-100 ${
      up ? 'bottom-full mb-2' : 'top-full mt-2'
    }`}
  >
    <span className="flex items-center gap-2 font-medium text-slate-100 whitespace-nowrap">
      {label}
      <KeyHint keys={shortcut} className="ml-auto rounded border border-slate-600 bg-slate-800 px-1.5 font-mono text-[10.5px] text-slate-200" />
    </span>
    {hint && <span className="mt-0.5 block whitespace-normal text-slate-400">{hint}</span>}
  </span>
);

/** An icon-only toolbar toggle; its name and shortcut show on hover or keyboard focus. */
export const ToolButton: React.FC<{
  label: string;
  shortcut?: string;
  hint?: string;
  pressed?: boolean;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}> = ({ label, shortcut, hint, pressed, onClick, disabled, children }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    aria-pressed={pressed}
    aria-keyshortcuts={shortcut === 'Drag' ? undefined : shortcut}
    aria-label={label}
    className={`group relative h-8 w-8 rounded-lg flex items-center justify-center transition-colors cursor-default disabled:opacity-35 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
      pressed ? 'bg-indigo-500/20 text-indigo-100 ring-1 ring-inset ring-indigo-400/60' : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
    }`}
  >
    {children}
    <ButtonTip label={label} shortcut={shortcut} hint={hint} />
  </button>
);

/** A toggle in the Split at pauses panel: one line, never broken. */
const panelChip = (on: boolean) =>
  `h-6 px-2 rounded-md text-[11.5px] border whitespace-nowrap shrink-0 cursor-default disabled:opacity-40 disabled:cursor-default ${on ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200' : 'border-slate-700 text-slate-300 hover:bg-slate-800'}`;

/** Wheel or arrow-key steps on a number land in the history as one change, this long after the last step. */
const STEP_COMMIT_MS = 450;

/**
 * A number on the line bar or in a line's properties, set on Enter or when the
 * field is left. The wheel over it or the up and down keys step it (Shift: ten
 * steps), and double-clicking its name puts it back to its default; it is lit
 * while it differs from that default. With several lines picked and their
 * values differing, it is empty with "mixed" as its hint, and whatever is set
 * goes to all of them.
 */
const NumberField: React.FC<{
  label: string;
  unit: string;
  value: number | null;
  step: number;
  digits: number;
  /** The field's width, for the digits it holds. */
  width: string;
  defaultValue?: number;
  /** Over it: name and unit stacked above the field rather than beside it. */
  stacked?: boolean;
  autoFocus?: boolean;
  onCommit: (value: number) => void;
}> = ({ label, unit, value, step, digits, width, defaultValue, stacked = false, autoFocus = false, onCommit }) => {
  const shown = value === null ? '' : value.toFixed(digits);
  const [text, setText] = useState(shown);
  const [focused, setFocused] = useState(false);
  const stepTimer = useRef<number | null>(null);
  const boxRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!focused && stepTimer.current === null) setText(shown);
  }, [shown, focused]);
  // Read from the field itself: it may be left in the same moment it was typed in.
  const commit = (typed: string) => {
    const v = parseFloat(typed.replace(',', '.'));
    if (Number.isFinite(v) && (value === null || Math.abs(v - value) > 10 ** -(digits + 1))) onCommit(v);
    else setText(shown);
  };
  const latest = useRef({ text, commit });
  latest.current = { text, commit };
  const flushSteps = () => {
    if (stepTimer.current === null) return;
    window.clearTimeout(stepTimer.current);
    stepTimer.current = null;
    latest.current.commit(latest.current.text);
  };
  const stepBy = (steps: number) => {
    const typed = parseFloat(latest.current.text.replace(',', '.'));
    const from = Number.isFinite(typed) ? typed : defaultValue ?? 0;
    const next = (from + steps * step).toFixed(digits);
    latest.current.text = next;
    setText(next);
    if (stepTimer.current !== null) window.clearTimeout(stepTimer.current);
    stepTimer.current = window.setTimeout(() => {
      stepTimer.current = null;
      latest.current.commit(latest.current.text);
    }, STEP_COMMIT_MS);
  };
  const stepRef = useRef(stepBy);
  stepRef.current = stepBy;
  // React's wheel listener is passive: the page would scroll as the number changes.
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const onWheel = (e: WheelEvent) => {
      const delta = e.deltaY || e.deltaX;
      if (!delta) return;
      e.preventDefault();
      stepRef.current((delta < 0 ? 1 : -1) * (e.shiftKey ? 10 : 1));
    };
    box.addEventListener('wheel', onWheel, { passive: false });
    return () => box.removeEventListener('wheel', onWheel);
  }, []);
  // Steps still waiting when the field goes (another line picked) land on the line they were made on.
  useEffect(() => () => flushSteps(), []);
  const changed = value !== null && defaultValue !== undefined && Math.abs(value - defaultValue) > 10 ** -(digits + 1);
  const hint = `Scroll or ↑ ↓ to change it (Shift: 10 steps)${defaultValue !== undefined ? ` · double-click “${label}” for ${defaultValue.toFixed(digits)}` : ''}`;
  return (
    <label className={`flex ${stacked ? 'flex-col items-start gap-1' : 'items-center gap-1.5'} text-[11px] text-slate-500`} title={hint}>
      <span
        className="select-none whitespace-nowrap"
        onDoubleClick={(e) => {
          e.preventDefault();
          if (defaultValue === undefined) return;
          if (stepTimer.current !== null) window.clearTimeout(stepTimer.current);
          stepTimer.current = null;
          setText(defaultValue.toFixed(digits));
          if (value === null || Math.abs(value - defaultValue) > 10 ** -(digits + 1)) onCommit(defaultValue);
        }}
      >
        {label}
      </span>
      <span
        ref={boxRef}
        className={`h-7 flex items-center gap-1 rounded-md border px-1.5 focus-within:border-indigo-400 ${changed ? 'border-indigo-500/70 bg-indigo-500/10' : 'border-edge bg-slate-950'}`}
      >
        <input
          type="text"
          inputMode="decimal"
          value={text}
          placeholder={value === null ? 'mixed' : undefined}
          autoFocus={autoFocus}
          aria-label={`${label} (${unit})`}
          onChange={(e) => setText(e.target.value)}
          onFocus={(e) => {
            setFocused(true);
            if (autoFocus) e.currentTarget.select();
          }}
          onBlur={(e) => {
            setFocused(false);
            if (stepTimer.current !== null) flushSteps();
            else commit(e.currentTarget.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              stepBy((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1));
            } else if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            else if (e.key === 'Escape') {
              if (stepTimer.current !== null) window.clearTimeout(stepTimer.current);
              stepTimer.current = null;
              setText(shown);
              (e.target as HTMLInputElement).blur();
            }
            if (e.key !== 'Escape' || !stacked) e.stopPropagation();
          }}
          style={{ width }}
          className="bg-transparent font-mono text-[12px] text-slate-100 tabular-nums placeholder:text-slate-600 focus:outline-none"
        />
        <span className="text-[10.5px] text-slate-500">{unit}</span>
      </span>
    </label>
  );
};

/** A small square button on the line bar, its name and shortcut on hover. */
const IconButton: React.FC<{ label: string; shortcut?: string; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; children: React.ReactNode }> = ({
  label,
  shortcut,
  onClick,
  children,
}) => (
  <button
    type="button"
    onClick={onClick}
    title={shortcut ? `${label} (${shortcut})` : label}
    aria-label={label}
    aria-keyshortcuts={shortcut}
    className="h-7 w-7 shrink-0 rounded-md border border-slate-700 flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 cursor-default focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
  >
    {children}
  </button>
);

/** A named action on the picked line's row, its shortcut beside the name. */
const LineAction: React.FC<{ label: string; shortcut: string; onClick: () => void; children: React.ReactNode; title?: string }> = ({ label, shortcut, onClick, children, title }) => (
  <button
    type="button"
    onClick={onClick}
    title={title ? `${title} (${shortcut})` : `${label} (${shortcut})`}
    aria-keyshortcuts={shortcut}
    className="h-7 px-2 shrink-0 rounded-md border border-slate-700 flex items-center gap-1.5 text-[11.5px] text-slate-200 hover:text-white hover:bg-slate-800 cursor-default whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
  >
    {children}
    {label}
    <kbd className="font-mono text-[10px] text-slate-500">{shortcut}</kbd>
  </button>
);

/** Closes a menu or popup on a press or a scroll outside it, or when the window loses focus or changes size. */
const useDismiss = (open: boolean, ref: React.RefObject<HTMLElement | null>, close: () => void) => {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) closeRef.current();
    };
    const shut = () => closeRef.current();
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('wheel', away, { capture: true, passive: true });
    window.addEventListener('blur', shut);
    window.addEventListener('resize', shut);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('wheel', away, true);
      window.removeEventListener('blur', shut);
      window.removeEventListener('resize', shut);
    };
  }, [open, ref]);
};

const TimelineDisclosure: React.FC<{
  label: string;
  icon: React.ReactNode;
  /** Just the icon; the name shows on hover. */
  iconOnly?: boolean;
  /** Which edge of the button the panel lines up with: its right (the default) or its left. */
  align?: 'start' | 'end';
  /** A wider panel, for entries with a line on what they do. */
  wide?: boolean;
  /** A small ▾ after the name. */
  caret?: boolean;
  children: (close: () => void) => React.ReactNode;
}> = ({ label, icon, iconOnly = false, align = 'end', wide = false, caret = false, children }) => {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  useDismiss(open, container, () => setOpen(false));
  useLayoutEffect(() => {
    if (!open || !trigger.current || !panel.current) return;
    const anchor = trigger.current.getBoundingClientRect();
    const menu = panel.current;
    const below = window.innerHeight - anchor.bottom - 14;
    // Up to the app's bar, which lies over the page and would hide the menu's top.
    const bar = document.getElementById('app-header')?.getBoundingClientRect().bottom ?? 0;
    const above = anchor.top - 14 - Math.max(0, bar);
    const height = menu.scrollHeight + 2;
    const flip = height > below && above > below;
    const available = Math.max(0, flip ? above : below);
    menu.style.left = `${clamp(align === 'start' ? anchor.left : anchor.right - menu.offsetWidth, 8, window.innerWidth - menu.offsetWidth - 8)}px`;
    menu.style.top = `${flip ? anchor.top - 6 : anchor.bottom + 6}px`;
    menu.style.transform = flip ? 'translateY(-100%)' : '';
    menu.style.maxHeight = `${available}px`;
  }, [open]);
  const close = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  return (
    <div
      ref={container}
      className="relative"
      onKeyDown={(e) => {
        if (!open || e.key !== 'Escape') return;
        e.stopPropagation();
        close();
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((was) => !was)}
        title={iconOnly ? label : undefined}
        aria-label={iconOnly ? label : undefined}
        className={`h-8 ${iconOnly ? 'w-8 justify-center' : 'px-2'} rounded-lg border border-edge flex items-center gap-1.5 text-xs whitespace-nowrap cursor-default hover:bg-slate-800 hover:text-white ${open ? 'bg-slate-800 text-white' : 'bg-slate-950 text-slate-300'}`}
      >
        {icon}{iconOnly ? null : <span data-bar-label> {label}</span>}
        {caret && <ChevronDown className="w-3.5 h-3.5 text-slate-500" />}
      </button>
      {open && (
        <div ref={panel} id={panelId} className={`et-menu fixed z-40 ${wide ? 'w-80' : 'w-52'} overflow-y-auto overflow-x-hidden overscroll-contain rounded-xl border border-slate-700 bg-slate-900 p-1.5 shadow-xl shadow-black/50`}>
          {children(close)}
        </div>
      )}
    </div>
  );
};

/** One entry of a line's right-click menu, or a rule between groups of them. */
type MenuEntry = { label: string; shortcut?: string; icon: React.ReactNode; run: () => void; danger?: boolean } | 'rule';
type MenuItem = Exclude<MenuEntry, 'rule'>;
/** A track's menu: its entries (some off when they have nothing to do), a row of colours and one of heights. */
type TrackMenuEntry =
  | 'rule'
  | (MenuItem & { off?: boolean })
  | { colours: { value: string | null; name: string; on: boolean; pick: () => void }[] }
  | { heights: { name: string; short: string; on: boolean; pick: () => void }[] };
/**
 * A line's right-click menu (Mock B, 2026-12-11): the one-key everyday actions as a row of
 * icons on top, then a short list by how often it is wanted, with a side menu for timing.
 */
type LineMenu = {
  quick: (MenuItem & { short: string })[];
  list: (MenuItem | 'rule' | { label: string; icon: React.ReactNode; sub: (MenuItem | 'rule')[] })[];
};

/** The Shortcuts sheet: keys, then what they do. */
/** Video edit's own keys for playing, first on its Shortcuts sheet (it has no play or speed buttons). */
const VIDEO_EDIT_PLAYING: { title: string; keys: [string, string][] } = {
  title: 'Playing in Video edit',
  keys: [
    ['Space', 'Play or pause'],
    ['[  ]', 'Slower, faster (0.75× to 1.5×)'],
    ['\\', 'Back to 1×'],
  ],
};

/** Video edit's keys for every track at once. */
const VIDEO_EDIT_WHOLE: { title: string; keys: [string, string][] } = {
  title: 'Every track',
  keys: [
    ['Ctrl + Shift + B', 'Cut every track at the playhead (Blade: Shift + click cuts them there)'],
    ['Y', 'Hold everything after the playhead: drag it, or , and . for a frame'],
    ['Ctrl + Shift + ,  .', 'Swap the picked clip or V1 piece with the one before, after'],
    ['Drag an edge on the Original', "V1's sound alone, before or after its picture (double-click: back with it)"],
  ],
};
/** Trim mode, the Source viewer's five ways in, takes and nested timelines (Video edit). */
const VIDEO_EDIT_MORE: { title: string; keys: [string, string][] } = {
  title: 'Trim mode, and putting clips in',
  keys: [
    ['T', 'Trim mode on the cut nearest the playhead (a dub line picked: Retake)'],
    ['J  L   K', 'There: run the cut earlier, later (again: faster), stop it'],
    [',  .   U   Space', 'There: a frame, the next side, play round the cut'],
    ['F9  F10  F12', 'From the Source viewer: Insert, Overwrite, Place on top'],
    ['F11   Shift + F11', 'Replace the picked clip, Fit to Fill the gap or the picked clip'],
    ['Alt + T', 'The takes of the picked clip'],
    ['Ctrl + Shift + G', 'What is picked on a timeline of its own (double-click its clip to open it)'],
  ],
};
/** The node graph of the Color page. */
const VIDEO_EDIT_COLOR: { title: string; keys: [string, string][] } = {
  title: 'Color page',
  keys: [
    ['Alt + S   Alt + P', 'A node after the picked one, beside it (parallel)'],
    ['Alt + L   Alt + O', 'Over it (layer), for what is outside its colour or window'],
    ['D   Del', 'With the nodes in hand: the picked one off or on, deleted (or the picked line)'],
    ['Drag from its right side', 'Join a node to another'],
    ['Double-click a still', 'Its colours on the shot at the playhead'],
  ],
};
const SHORTCUTS: { title: string; keys: [string, string][] }[] = [
  {
    title: 'Playing',
    keys: [
      ['Space', 'Play or pause'],
      ['/', 'Play from the picked line'],
      ['Ctrl + F', 'The video in full screen, and back'],
      ['Home  End', 'To the start, to the end'],
      ['Alt + ←   Alt + →', 'Back to where you were listening, and forward again'],
    ],
  },
  {
    title: 'Picking',
    keys: [
      ['Click', 'Pick a line'],
      ['Ctrl + click', 'Add or drop a line'],
      ['Drag on empty lane', 'Pick the lines it crosses'],
      ['Ctrl + A', 'Pick every line'],
      ['← →', 'The line before, the line after'],
      ['Esc', 'Let go'],
    ],
  },
  {
    title: 'The picked line',
    keys: [
      ['Right-click  Shift + F10', 'Everything it can do'],
      ['Double-click  F2', 'Its start, speed, gain and fades'],
      ['S', 'Split at the pointer or the playhead'],
      ['G', 'Join with its next part'],
      ['A', 'Align to the original'],
      ['O', 'Use original: the picked line plays the original\'s voice where it is; O again brings the dub back'],
      ['M', 'Mute'],
      ['L', 'Lock'],
      [',  .', 'Nudge 10 ms (Shift: 100 ms)'],
      ['T', 'Takes'],
      ['Alt + V', 'Volume lines of the tracks'],
      ['D', 'Split at pauses'],
      ['Q', 'Tighten silences'],
      ['Shift + [   Shift + ]', 'Start or end it at the playhead'],
      ['Del', 'Remove'],
      ['Shift + Del', 'Ripple delete: what is after it moves up'],
    ],
  },
  {
    title: 'Timeline',
    keys: [
      ['B', 'Blade: a click cuts a line there, a drag moves the cut'],
      ['N', 'Snap'],
      ['Shift + drag', 'Ripple: push the lines after along'],
      ['Drag a cut', 'Its middle moves it, its left and right side trim the part there (Shift: one part alone)'],
      [',   .', 'The picked edge or cut a frame earlier, later (Shift: 5); Del takes a picked cut out'],
      ['Esc while dragging', 'Put it back'],
      ['Drag on the ruler', 'Move the playhead and hear what is there'],
      ['Shift + S', 'Sound while dragging, on or off'],
      ['Shift + M', 'Marker at the playhead (on one: edit it)'],
      ['Shift + ↑  Shift + ↓', 'Previous, next marker'],
      ['Right-click the ruler', 'Marker there'],
      ['Double-click a marker', 'Name, notes, colour, duration'],
      ['Right-click a marker', 'Its colour, delete'],
      ['=  −', 'Zoom in, out'],
      ['Shift + Z', 'Whole track, and back'],
      ['Scroll  Ctrl + scroll', 'Move, zoom'],
      ['Ctrl + Z  Ctrl + Shift + Z', 'Undo, redo'],
      ['Ctrl + C  Ctrl + V', 'Copy the picked lines or clips, paste at the playhead, in this project or another (a picked stretch of the original goes on the dub)'],
      ['Ctrl + X', 'Cut the picked lines or clips: Ctrl + V puts them at the playhead'],
      ['Ctrl + D', 'Duplicate the picked lines or clips, right after them'],
    ],
  },
  {
    title: 'Tracks',
    keys: [
      ['Drop audio files', 'On a track: there. Elsewhere: a new track'],
      ['Click a track name', 'Pick the track: Del deletes it, F2 renames it (Ctrl, Shift: several)'],
      ['Shift + H', 'Video edit: only the picked tracks in sight, and back (right-click a name: hide it)'],
      ['Right-click a track name', 'Add audio, add, copy, rename, move, colour, height, lock, delete, delete every empty track'],
      ['Padlock on a lane name', 'Lock the track: nothing on it moves, trims or cuts by hand'],
      ['Drag a clip up or down', 'Onto another track'],
      ['Drag a track’s name up or down', 'Move the track'],
      ['Scroll over the track names', 'See the tracks above and below'],
      ['Drag a track’s bottom edge', 'Make it taller or shorter (double-click: back to its size)'],
    ],
  },
  {
    title: 'A number',
    keys: [
      ['Scroll  ↑ ↓', 'Change it (Shift: 10 steps)'],
      ['Double-click its name', 'Back to its default'],
      ['Enter  Esc', 'Set it, leave it as it was'],
    ],
  },
];

/**
 * The scroll bar under the lanes: a thumb as wide as the stretch on screen.
 * Drag it anywhere to scroll, click the track to jump there. It only scrolls
 * (user, 2026-12-27): zooming by its ends took most of a long dub's small
 * thumb, so a drag meant to scroll zoomed instead.
 */
const TimelineScrollbar: React.FC<{
  total: number;
  start: number;
  span: number;
  /** Where Back goes (Alt + ←): a small mark. */
  mark?: number | null;
  onScroll: (start: number) => void;
}> = ({ total, start, span, mark = null, onScroll }) => {
  const track = useRef<HTMLDivElement>(null);
  const len = Math.max(total, span, 1e-6);
  const left = clamp(start / len, 0, 1) * 100;
  const width = clamp((span / len) * 100, 1.5, 100);
  const drag = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || !track.current) return;
    e.preventDefault();
    e.stopPropagation();
    const perPx = len / Math.max(1, track.current.getBoundingClientRect().width);
    const x0 = e.clientX;
    const s0 = start;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => onScroll(clamp(s0 + (ev.clientX - x0) * perPx, 0, Math.max(0, len - span)));
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };
  // A click beside the thumb brings that stretch on screen, centred.
  const jump = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    const box = e.currentTarget.getBoundingClientRect();
    const at = ((e.clientX - box.left) / Math.max(1, box.width)) * len;
    onScroll(clamp(at - span / 2, 0, Math.max(0, len - span)));
  };
  const whole = width >= 99.9;
  return (
    <div
      ref={track}
      role="scrollbar"
      aria-orientation="horizontal"
      aria-label="Scroll the timeline"
      aria-valuemin={0}
      aria-valuemax={Math.round(len)}
      aria-valuenow={Math.round(start)}
      onPointerDown={jump}
      className="relative h-2.5 my-1 rounded-full bg-slate-950 border border-edge cursor-default"
    >
      <div
        onPointerDown={drag}
        title={whole ? 'The whole timeline is on screen' : 'Drag to scroll'}
        className={`absolute -top-px -bottom-px rounded-full ${whole ? 'bg-slate-700/50 hover:bg-slate-600/60' : 'bg-slate-600/80 hover:bg-slate-500'}`}
        style={{ left: `${left}%`, width: `${width}%` }}
      />
      {mark !== null && <span aria-hidden="true" className="absolute inset-y-0 w-0.5 -ml-px rounded-full bg-indigo-300 pointer-events-none" style={{ left: `${clamp(mark / len, 0, 1) * 100}%` }} />}
    </div>
  );
};

const formatLevel = (db: number) => `${db > 0 ? '+' : db < 0 ? '−' : ''}${Math.abs(db).toFixed(1)} dB`;

/**
 * A speaker's lane header: who it is, who voices them, how many lines they
 * have, and their mute, solo and level. The level is in the file; mute and
 * solo are for listening, while the dub plays live. The lane for clips of the
 * original has only its name.
 */
const SpeakerLaneHead: React.FC<{ name: string; lanes: SpeakerLanes; lines: number; heard: boolean; live: boolean; height: number; badge?: string; lock?: React.ReactNode }> = ({
  name,
  lanes,
  lines,
  heard,
  live,
  height,
  badge,
  lock,
}) => {
  const saved = lanes.levels[name] ?? 0;
  // The fader moves freely while dragged; the level is set, and the file rendered, when it is let go.
  const [db, setDb] = useState(saved);
  useEffect(() => setDb(saved), [saved]);
  const commit = (value: number) => {
    if (Math.abs(value - saved) > 1e-6) lanes.onLevel(name, value);
  };
  if (name === ORIGINAL_SPEAKER) {
    return (
      <div data-badge={badge} data-lane-name={name} className="calm-row px-2 flex flex-col justify-center gap-0.5 border-t border-edge/80 first:border-t-0 overflow-hidden" style={{ height }} title={`Original clips: ${lines}. Drag a stretch of the original down here.`}>
        <span className="flex items-center gap-1.5 text-[11.5px] text-slate-300">
          <span data-calm-dot className="w-2 h-2 rounded-sm shrink-0" style={{ background: ORIGINAL_HUE }} />
          Original clips
          <span data-calm-extra data-calm-count className="ml-auto text-[10px] text-slate-500 tabular-nums">{lines}</span>
        </span>
        {height >= SHOW_CAPTION_PX && <span data-calm-extra className="text-[10px] text-slate-500 leading-snug">Drag a stretch of the original down here.</span>}
      </div>
    );
  }
  const monitor = lanes.monitor[name] ?? { muted: false, solo: false };
  const listenNote = live ? '' : " Heard once the dub's lines are open.";
  const toggle = (on: boolean, onClass: string) =>
    `w-[22px] h-5 rounded-[5px] border text-[10.5px] font-semibold flex items-center justify-center cursor-default transition-colors ${
      on ? onClass : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-100 hover:border-slate-500'
    }`;
  return (
    <div data-badge={badge} data-lane-name={name} className="calm-row px-2 flex flex-col justify-center gap-0.5 border-t border-edge/80 first:border-t-0 min-w-0 overflow-hidden" style={{ height }}>
      <span className="flex items-center gap-1.5 text-[11.5px] text-slate-200 min-w-0">
        <span data-calm-dot className="w-2 h-2 rounded-sm shrink-0" style={{ background: lanes.colors[name] ?? '#818cf8' }} />
        <span className="truncate" title={`${name}: ${lines} ${lines === 1 ? 'line' : 'lines'}${lanes.captions[name] ? ` · ${lanes.captions[name]}` : ''}`}>
          <SpeakerName name={name} />
        </span>
        <span data-calm-extra data-calm-count className="ml-auto shrink-0 text-[10px] text-slate-500 tabular-nums">
          {lines} {lines === 1 ? 'line' : 'lines'}
        </span>
        {lock}
      </span>
      {lanes.captions[name] && height >= SHOW_CAPTION_PX && (
        <span data-calm-extra className="block text-[10px] text-slate-500 truncate" title={lanes.captions[name]}>
          {lanes.captions[name]}
        </span>
      )}
      {height >= SHOW_CONTROLS_PX && <span className="flex items-center gap-1">
        <button
          type="button"
          aria-pressed={monitor.muted}
          data-on={monitor.muted || undefined}
          aria-label={`Mute ${name}`}
          title={`Mute: don't hear ${name}. The file keeps them.${listenNote}`}
          onClick={() => lanes.onMonitor(name, { muted: !monitor.muted })}
          className={toggle(monitor.muted, 'border-rose-500 bg-rose-500 text-white')}
        >
          M
        </button>
        <button
          type="button"
          aria-pressed={monitor.solo}
          data-on={monitor.solo || undefined}
          aria-label={`Solo ${name}`}
          title={`Solo: hear only what is soloed, speakers and tracks; the original and everything else go quiet. The file keeps everyone.${listenNote}`}
          onClick={() => lanes.onMonitor(name, { solo: !monitor.solo })}
          className={toggle(monitor.solo, 'border-amber-400 bg-amber-400 text-amber-950')}
        >
          S
        </button>
        <input
          type="range"
          min={MIN_SPEAKER_DB}
          max={MAX_SPEAKER_DB}
          step={0.5}
          value={db}
          aria-label={`${name} level`}
          aria-valuetext={formatLevel(db)}
          title={`${name}'s level in the dub, which the file is rendered with. Double-click for 0 dB.`}
          onChange={(e) => setDb(Number(e.target.value))}
          onPointerUp={(e) => commit(Number(e.currentTarget.value))}
          onKeyUp={(e) => commit(Number(e.currentTarget.value))}
          onDoubleClick={() => {
            setDb(0);
            commit(0);
          }}
          className={`flex-1 min-w-0 h-1 accent-indigo-400 cursor-default transition-opacity ${heard ? '' : 'opacity-40'}`}
        />
        <span data-calm-hover className="shrink-0 min-w-[3.25rem] whitespace-nowrap text-right font-mono text-[10.5px] text-slate-400 tabular-nums">{formatLevel(db)}</span>
      </span>}
    </div>
  );
};

/**
 * A track's lane header: its name (double-click or F2 to rename), how many
 * clips it has, its mute and solo for listening, and its level, which the
 * "Dub + tracks" file is mixed with. Right-click, or the ⋯ button, opens its
 * menu.
 */
const TrackLaneHead: React.FC<{
  track: AudioTrack;
  clips: number;
  /** What its files are, under its name: the first file's name, rate and channels. */
  caption: string;
  heard: boolean;
  monitor: SpeakerMonitor;
  renaming: boolean;
  onMonitor: (patch: Partial<SpeakerMonitor>) => void;
  onLevel: (db: number) => void;
  onRename: (name: string | null) => void;
  onStartRename: () => void;
  onMenu: (x: number, y: number) => void;
  height: number;
  /** A press on the header itself (not its buttons or level): the start of dragging the track up or down. */
  onDragStart: (e: React.PointerEvent<HTMLDivElement>) => void;
  /** This track is being dragged. */
  dragging: boolean;
  /** Its padlock, when tracks can be locked. */
  lock?: React.ReactNode;
  /** The first header of its row: no rule above it. */
  first?: boolean;
  /** Its badge (A3…), as Resolve numbers its audio tracks. */
  badge?: string;
  /** Picked by a click on it. */
  picked?: boolean;
}> = ({ track, clips, caption, heard, monitor, renaming, onMonitor, onLevel, onRename, onStartRename, onMenu, height, onDragStart, dragging, lock, first = false, badge, picked = false }) => {
  const [db, setDb] = useState(track.gainDb);
  useEffect(() => setDb(track.gainDb), [track.gainDb]);
  const commit = (value: number) => {
    if (Math.abs(value - track.gainDb) > 1e-6) onLevel(value);
  };
  const toggle = (on: boolean, onClass: string) =>
    `w-[22px] h-5 rounded-[5px] border text-[10.5px] font-semibold flex items-center justify-center cursor-default transition-colors ${
      on ? onClass : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-100 hover:border-slate-500'
    }`;
  return (
    <div
      data-badge={badge}
      data-track-head
      data-head-picked={picked || undefined}
      className={`calm-row px-2 flex flex-col justify-center gap-0.5 ${first ? '' : 'border-t border-edge/80'} min-w-0 overflow-hidden touch-none select-none ${dragging ? 'bg-indigo-500/15 opacity-70' : ''}`}
      style={{ height, cursor: 'default' }}
      title="Click to pick the track (Delete takes it away), drag up or down to move it"
      onPointerDown={(e) => {
        if (e.button !== 0 || renaming || (e.target as HTMLElement).closest('button, input')) return;
        onDragStart(e);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(e.clientX, e.clientY);
      }}
    >
      <span className="flex items-center gap-1.5 text-[11.5px] text-slate-200 min-w-0">
        <span data-calm-dot data-tint={track.tint ? '' : undefined} className="w-2 h-2 rounded-sm shrink-0" style={{ background: track.tint ?? track.color }} />
        {renaming ? (
          <input
            autoFocus
            defaultValue={track.name}
            aria-label="Track name"
            maxLength={60}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={(e) => onRename(e.currentTarget.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') onRename(e.currentTarget.value);
              else if (e.key === 'Escape') onRename(null);
            }}
            className="min-w-0 flex-1 h-5 px-1 rounded bg-slate-950 border border-indigo-400 text-[11.5px] text-slate-100 focus:outline-none"
          />
        ) : (
          <span className="truncate" title={`${track.name}: ${clips} ${clips === 1 ? 'clip' : 'clips'}${caption ? ` · ${caption}` : ''}. Double-click to rename.`} onDoubleClick={onStartRename}>
            {track.name}
          </span>
        )}
        {!renaming && (
          <span data-calm-extra data-calm-count className="ml-auto shrink-0 text-[10px] text-slate-500 tabular-nums">
            {clips} {clips === 1 ? 'clip' : 'clips'}
          </span>
        )}
        {!renaming && lock}
        <button
          type="button"
          aria-label={`${track.name}: track menu`}
          title="Add audio, copy, rename, colour, height, move or delete"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            onMenu(r.left, r.bottom + 4);
          }}
          className="shrink-0 w-5 h-5 rounded-md flex items-center justify-center text-slate-500 hover:text-slate-100 hover:bg-slate-800 cursor-default"
        >
          <MoreHorizontal className="w-3.5 h-3.5" />
        </button>
      </span>
      {caption && height >= SHOW_CAPTION_PX && (
        <span data-calm-extra className="block text-[10px] text-slate-500 truncate" title={caption}>
          {caption}
        </span>
      )}
      {height >= SHOW_CONTROLS_PX && <span className="flex items-center gap-1">
        <button
          type="button"
          aria-pressed={monitor.muted}
          data-on={monitor.muted || undefined}
          aria-label={`Mute ${track.name}`}
          title={track.videoInsertId ? 'Mute this track in playback and export' : "Mute: don't hear this track here. The Dub + tracks file keeps it."}
          onClick={() => onMonitor({ muted: !monitor.muted })}
          className={toggle(monitor.muted, 'border-rose-500 bg-rose-500 text-white')}
        >
          M
        </button>
        <button
          type="button"
          aria-pressed={monitor.solo}
          data-on={monitor.solo || undefined}
          aria-label={`Solo ${track.name}`}
          title="Solo: hear only what is soloed, tracks and speakers; the dub, the original and everything else go quiet. The Dub + tracks file keeps every track."
          onClick={() => onMonitor({ solo: !monitor.solo })}
          className={toggle(monitor.solo, 'border-amber-400 bg-amber-400 text-amber-950')}
        >
          S
        </button>
        <input
          type="range"
          min={MIN_SPEAKER_DB}
          max={MAX_SPEAKER_DB}
          step={0.5}
          value={db}
          aria-label={`${track.name} level`}
          aria-valuetext={formatLevel(db)}
          title={`${track.name}'s level, heard here and in the Dub + tracks file. Double-click for 0 dB.`}
          onChange={(e) => setDb(Number(e.target.value))}
          onPointerUp={(e) => commit(Number(e.currentTarget.value))}
          onKeyUp={(e) => commit(Number(e.currentTarget.value))}
          onDoubleClick={() => {
            setDb(0);
            commit(0);
          }}
          className={`flex-1 min-w-0 h-1 accent-indigo-400 cursor-default transition-opacity ${heard ? '' : 'opacity-40'}`}
        />
        <span data-calm-hover className="shrink-0 min-w-[3.25rem] whitespace-nowrap text-right font-mono text-[10.5px] text-slate-400 tabular-nums">{formatLevel(db)}</span>
      </span>}
    </div>
  );
};

/** Where a lane given from outside is on screen, to draw on the timeline's own clock. */
export interface LaneClock {
  /** A time's place across the lane, in % of its width. */
  pct: (t: number) => number;
  windowStart: number;
  windowSeconds: number;
  /** Seconds drawn past the right edge, so a glide or a wheel scroll shows no gap. */
  ahead: number;
  /** Seconds drawn before the left edge, so a wheel scroll back shows no gap. */
  behind: number;
  /** Whether any of `start`–`end` is drawn. */
  onScreen: (start: number, end: number) => boolean;
  /** The time under a pointer at `clientX`. */
  timeAt: (clientX: number) => number;
  /** The colour of the dub line that plays most over `start`–`end`, as its clip is drawn; none with Clip colours = DaVinci green or no line under it. */
  dubHueAt?: (start: number, end: number) => string | undefined;
  /** How the dub's lines are drawn at this zoom, for a lane of captions to join the same way; `under` is the line playing most over `start`–`end`, and its colour. */
  far?: { view: FarView; tone: TrackTone; under: (start: number, end: number) => { line: number; hue?: string } | undefined };
}

/** A lane drawn above the Original on the same clock, given from outside (Video edit: the video, the captions). */
export interface ExtraLane {
  key: string;
  /** Its own height (px), until its bottom edge is dragged. */
  height: number;
  /** Its name, for the tip while its height is dragged (V1, Captions …). */
  label?: string;
  /** End of its media in timeline seconds, including when the lane is hidden. */
  mediaEnd?: number;
  /** Its header, in the column of lane names. */
  head: React.ReactNode;
  render: (clock: LaneClock) => React.ReactNode;
  fileDrop?: 'video';
  /** The video track (2 = V2, …) a file dropped on this lane goes on. */
  videoTrack?: number;
  /** A double-click on the lane (not on a box): the time under the pointer. */
  onEmptyDoubleClick?: (time: number) => void;
  /** A right-click on its header: the track's menu (add tracks, move, delete). */
  onHeadMenu?: (e: React.MouseEvent, sight?: SightEntry[]) => void;
  /** Video edit can toggle this lane from View. Other extra lanes are always shown. */
  visibility?: { label: string; shownByDefault: boolean };
  /** Lanes side by side with the same group fold into one row (two or more of them shown). */
  group?: { id: string; label: string };
  /** What the folded row shows of this lane: its clips' spans, in `color`. */
  bars?: { start: number; end: number; id?: string }[];
  color?: string;
  /** A click on one of `bars` in the folded row (one with an `id`) opens the group and picks that clip. */
  onPickBar?: (id: string) => void;
  /** What it holds, for Video edit's Tracks shown: a kind not picked folds into one row. */
  kind?: LaneKind;
  /** Its `bars` with an id can be picked by a box dragged over empty lane; each comes back as `pick:id`. */
  pick?: string;
}

export type { LaneKind, TrackView };
/** What a picture, caption or text track's own menu says of seeing it alone or not at all; the timeline gives them with the right-click. */
export type SightEntry = { label: string; shortcut?: string; icon: React.ComponentType<{ className?: string }>; on: () => void; disabled?: boolean };

/** A folded group's row, and an open group's header row, in px. */
const GROUP_FOLDED_PX = 28;
const GROUP_OPEN_PX = 20;
/** Video edit: how tall the video tracks' pane is, over the audio's (px). */

/** The dub line picked on the timeline, as Video edit's Inspector shows it. */
export interface PickedDubLine {
  id: string;
  /** "04", "03b"; for several picked, the last one picked. */
  label: string;
  /** How many parts are picked: the Inspector's settings go to all of them. */
  count: number;
  /** Its speaker, with several speakers. */
  speaker: string | null;
  /** The line's words; empty for a clip. */
  text: string;
  /** The script lines (cues) it was voiced from; empty for a clip. */
  cueIds: string[];
  /** A clip rather than a line of the dub: of the original, or a file on a track. */
  clip: string | null;
  /** A line of another project's dub pasted here: the project it is retaken in. */
  lineOf?: AudioFileInfo['lineOf'];
  start: number;
  end: number;
  rate: number;
  gainDb: number;
  fadeIn: number;
  fadeOut: number;
  muted: boolean;
  locked: boolean;
  /** Why it is out of sync, or null when it is in sync (or a clip). */
  problem: string | null;
}

/** What Video edit's keys and Inspector do to the picked dub line. */
export interface DubLineActions {
  addAudio: (file: File, at?: number) => Promise<void>;
  /** A sound on the track called `name` (one of that name with room there, else a new one); its clip's key. */
  placeSound: (file: File, at: number, name: string) => Promise<string | null>;
  /** That clip taken off again, and its track when nothing else is on it. */
  dropSound: (key: string) => void;
  split: () => void;
  /** Moves the line so its first word starts with the original's (A). */
  align: () => void;
  /** Plays from just before the line (/). */
  playFrom: () => void;
  /** The line back to how Sync placed it. */
  reset: () => void;
  join: () => void;
  mute: () => void;
  lock: () => void;
  /** `ripple`: what is after it on its track moves up (Shift + Del). */
  remove: (ripple?: boolean) => void;
  retake: () => void;
  set: (patch: Partial<Pick<SyncEditPart, 'rate' | 'gainDb' | 'fadeIn' | 'fadeOut'>>) => void;
  unpick: () => void;
  /** Ctrl + A: every line of the dub. */
  selectAll: () => void;
  /** Every line of the dub picked (after Ctrl + A). */
  allPicked: () => boolean;
  /** Every line in sight picked: what Ctrl + A picks while some tracks are out of sight. */
  seenPicked: () => boolean;
  /** Tracks brought into sight (by the key each keeps its height under): something was just put on them. */
  showTracks: (keys: string[]) => void;
  /** Where each part of the dub plays, for other tracks' clips to land on. */
  spans: () => { start: number; end: number }[];
  /** The marks of the music's beats, for the magnet of the video's clips. */
  beats: () => BeatMark[];
  /** Everything picked and dragged from `clientX`: the whole timeline moves, by the project's lead-in. */
  leadDrag: (clientX: number, onClick?: () => void) => void;
  /**
   * Moves the dub lines under `spans` (captions moved in Video edit) by `by` seconds, as one step.
   * `before` hears how far they can go (Snap may stop them short) just before the step is sent.
   * False when no line is under them or none can move.
   */
  shiftUnder: (spans: { from: number; to: number }[], by: number, before: (moved: number) => void) => boolean;
  /** The dub lines `shiftUnder` would move, where they are now, and how far they would go of `by`; null when none would. */
  linesUnder: (spans: { from: number; to: number }[]) => { spans: { start: number; end: number }[]; goes: (by: number) => number } | null;
  /** Lines or clips of the sound copied or cut last, here or in another project, for Ctrl + V. */
  hasCopied: () => boolean;
  /** Puts them at the playhead. */
  paste: () => void;
  /** A stretch of the original is picked, for Ctrl + C. */
  stretchPicked: () => boolean;
  /** Whether a track picked by its name takes this key (Delete, F2, Esc): the timeline's own listener acts on it, nothing else may. */
  headKey: (e: KeyboardEvent) => boolean;
  /** The own sound of the video clips `ids` and the track it is on, for a cut clip to get it back when pasted. */
  soundsOf: (ids: string[]) => Record<string, { edit: SyncLineEdit; track: AudioTrack }>;
  /** The timeline's own keys (D, Q, L, N, /, ← →, F2, ?…), for a key pressed with the focus elsewhere in Video edit; true when one acted. */
  key: (e: KeyboardEvent) => boolean;
}

/** Video edit's hold on the dub's lanes: one Blade for every track, and the picked line for its Inspector. */
export interface VideoTimelineBridge {
  /** The render cache's line on the ruler: heavy stretches, made or not yet. */
  cache?: CacheSpan[];
  /** The stretch on screen when the timeline opens (a short film on a long video's timeline); null for all of it. */
  openOn?: { start: number; end: number } | null;
  mediaFile?: (id: string) => File | undefined;
  blade: boolean;
  setBlade: (on: boolean) => void;
  /** Where the Blade's line is now: the lanes given from outside cut there. */
  bladeT?: { current: number | null };
  /** What that line lands on (the playhead, edges, cuts, markers); null with Snap off. */
  bladeMarks?: () => SnapMark[] | null;
  /** Shift + click with the Blade: every track cut there. */
  cutAll?: (t: number) => void;
  /** Everything after a time held together (Y), drawn over every track. */
  held?: HeldRest | null;
  /** Trim mode's cut, drawn over every track while it is on. */
  trimLine?: TrimLineStore | null;
  /** A track of its own under all the others, always in sight (an AI app's work): its height for the seconds on screen. */
  foot?: { height: (seconds: number) => number; render: (clock: LaneClock) => React.ReactNode; over: (clock: LaneClock) => React.ReactNode } | null;
  /** Where the MP4 ends on the timeline, for a song made to end with it. */
  endAt?: number;
  /** The volume lines of the dub and of the Original, which are the mix's; a sound track keeps its own. */
  busLines?: { dub?: VolumeKey[]; original?: VolumeKey[]; onChange: (bus: 'dub' | 'original', line: VolumeKey[] | undefined) => void } | null;
  /** The buses a sound track can go to: Music first, then the dub's and the user's own. */
  buses?: { list: { id: string; name: string }[]; /** A new bus, with this track sent to it. */ onNew: (trackId: string) => void } | null;
  /** Drawn over the Original lane: V1's sound edges. */
  sourceOver?: (clock: LaneClock) => React.ReactNode;
  onPicked: (line: PickedDubLine | null) => void;
  /** The room Video edit has for the tracks: its height with the picture's (`body`), the least the picture keeps, and whether the border between them was dragged (then the tracks fit what that leaves). `onFit` lets it go again. */
  room?: { body: number; stage: number; dragged: boolean; /** `dragged` is the page's doing (the Sound page gives the timeline all under its top), not the user's. */ byPage?: boolean; onFit: () => void };
  /** Filled in by the timeline on each draw. */
  actions: { current: DubLineActions | null };
  /** How the video's clips are drawn on their tracks (stills all along, the ends only, the name): picked in View options. */
  clipLook?: { value: string; options: { id: string; label: string; icon: React.ComponentType<{ className?: string }> }[]; onChange: (id: string) => void };
  /** What the corner over the heads shows under the playhead's timecode: the whole length, and the speed when it is not 1×. */
  corner?: { length: number; rate: number; /** J's backwards speed (0 when not going back). */ back?: number };
  /** A box dragged over empty lanes with `pick` (see the timeline's onVideoMarquee). */
  onMarquee?: (keys: string[], additive: boolean) => void;
  /** Every clip, text, look and caption of Video edit picked: with every dub line too, a drag moves the whole timeline. */
  wholePicked?: () => boolean;
  /** The picked piece of V1: its own sound is outlined with it on the Original. */
  pickedV1?: { start: number; end: number } | null;
  /**
   * V1's cut-off start, for that drag: past no lead-in, left goes on to cut
   * the start of the video. `most`: as far as it may go; `preview` while
   * dragging (null when done); `commit` saves the lead-in and the cut together.
   */
  cutStart?: { at: () => number; most: () => number; preview: (start: number | null) => void; commit: (lead: number, start: number) => void };
}

export const SyncEditTimeline: React.FC<{
  bank: SyncBank;
  bankBlob: Blob | null | undefined;
  baseReport: SyncReport;
  edits: SyncEdits | null | undefined;
  /** Edits made, with a name for the history; `tracks` when the tracks changed too, in the same step. */
  onChange: (edits: SyncEdits, label: string, tracks?: AudioTrack[]) => void;
  /** Tracks of outside audio under the dub: files dropped on the timeline. Without it, no tracks. */
  audio?: AudioTrackLanes;
  /**
   * The project's one history: when given, Undo, Redo and History here step
   * through every change to the project (takes, voice changes, Sync, the
   * script), kept with it, instead of this editor's own edits while it is open.
   */
  projectHistory?: ProjectHistoryView;
  status: SyncEditStatus;
  /** The dub plays live from its lines: edits are heard at once while the file renders behind. */
  live?: boolean;
  /** The lines, decoded, for live playback; null when they go (a new sync, or the editor closing). */
  onBankAudio?: (buffer: WaveAudio | null) => void;
  /**
   * The edits as a drag has them, while it lasts, so the live dub plays them
   * as the line moves; null when a drag ends without changing anything.
   */
  onDraft?: (edits: SyncEdits | null) => void;
  /**
   * The edits as a drag has them, on every frame it draws (stretches too), for
   * what follows the dub on screen, such as the captions; null once it ends.
   */
  onDragEdits?: (edits: SyncEdits | null) => void;
  onRetry: () => void;
  sourceBuffer: WaveAudio | null | undefined;
  /** V1's pieces where the user put them (services/v1Runs.ts): the Original lane shows and gives them so. Null while V1 is whole. */
  runs?: V1Runs | null;
  /** The source's length, which the dub is as long as. */
  total: number;
  targetLanguage: string;
  currentTime: number;
  isPlaying: boolean;
  getLiveTime?: () => number | null;
  onSeek: (time: number) => void;
  onPlayFrom: (time: number) => void;
  onClose: () => void;
  /** The dub line picked alone (its key), or null: Edit timing's line card shows it. */
  onPickLine?: (key: string | null) => void;
  /** A lane's header with its mute, solo, fader and meter; without it the lanes show their names. */
  renderTrackHead?: (track: 'source' | 'synth', label: string, dot: string, badge?: React.ReactNode) => React.ReactNode;
  /** With several speakers: one lane each, with a level, mute and solo. Without it, one dub lane. */
  speakerLanes?: SpeakerLanes;
  /** Opens the takes of a line (TakesPanel): new readings of it, voiced now, to pick from. */
  /** Opens the retake window on a line; with `follow`, only moves an open window to it. */
  /**
   * `copy`: the Alt + drag copy picked, retaken on its own; the line itself doesn't change.
   * `parts`: the picked parts of a line cut in several: the window opens on their words.
   */
  onOpenTakes?: (key: string, phrase?: { from: number; to: number }, follow?: boolean, copy?: string, parts?: string[]) => void;
  /** Saves one line of the dub as it plays now (WAV); absent while there is no rendered dub. */
  onDownloadLine?: (key: string) => void;
  /** Opens the Background window: Keep background (ElevenLabs, uses credits), or the kept one's level and M&E. */
  onOpenBackground?: () => void;
  /** True when a background is kept under the dub (its menu entry then reads Background…). */
  backgroundKept?: boolean;
  elApiKey?: string;
  takesUnavailableKeys?: string[];
  /** The editor's own markers with notes; Shift + M adds one at the playhead. */
  markers?: TimelineNote[];
  onMarkersChange?: (markers: TimelineNote[]) => void;
  /** Each track's height (px) where it was dragged from its own, by lane name; kept with the project. */
  trackHeights?: Record<string, number> | null;
  /** The project's lead-in: seconds of black and silence before the original's 0; the timeline starts that far before it. */
  leadIn?: number;
  /** A new lead-in, from a drag of everything (Video edit, after Ctrl + A). */
  onLeadInChange?: (seconds: number) => void;
  onTrackHeightsChange?: (heights: Record<string, number>) => void;
  /** Snap (the magnet), when the project keeps it: on unless turned off. Without it the timeline keeps its own, on at first. */
  snap?: boolean;
  onSnapChange?: (on: boolean) => void;
  /** Locked tracks, by lane (DUB_LOCK for the dub's own): nothing on them moves, trims or cuts by hand. */
  lockedLanes?: string[] | null;
  /** Without it, no track can be locked here. */
  onLockedLanesChange?: (lanes: string[]) => void;
  /** Lanes above the Original, on the same clock (Video edit). Their heights can be dragged too, kept under `x:` + key. */
  extraLanes?: ExtraLane[];
  /**
   * A box dragged over empty lanes with `pick`: what it covers (`pick:id` each),
   * and whether Ctrl was held (add to what is picked). A plain click on empty
   * lane sends nothing covered.
   */
  onVideoMarquee?: (keys: string[], additive: boolean) => void;
  /** Video files dropped: at `time`, on video track `track` when dropped on one (else the first free one). */
  onDropVideo?: (files: File[], time: number, track?: number) => void;
  /** A ready-made title dragged from the Titles page and dropped at `time` (its id, as TitlesPanel's TITLE_DRAG carries it). */
  onDropTitle?: (id: string, time: number) => void;
  /** More buttons in the tool group, beside Snap and Ripple (Video edit: the video track tools). */
  extraTools?: React.ReactNode;
  /** Auto-fix's button (AutoFixButton), last in the Edit group: Edit timing only. */
  autoFix?: React.ReactNode;
  /** Play, step and the time, in the middle of the tool row (Video edit: its picture has no row of its own). */
  transport?: React.ReactNode;
  /** What the title says; "Edit timing" when left out. */
  title?: string;
  /** Video edit: which tracks show open (the page picks one; the dropdown changes it). */
  trackView?: { value: TrackView; onChange: (view: TrackView) => void };
  /** Video edit: its Blade, its Inspector and its keys on the dub's lines. */
  videoBridge?: VideoTimelineBridge;
  /** What a copy says of the project it is taken in, and how one from another project is pasted. */
  copyDesk?: CopyDesk;
  /**
   * Edit timing: the line bar under the lanes (Mock B, 2026-12-19), drawn by the page with the line's words.
   * `pickedKey` is the picked dub line's unit (null: none), `label` its part's name ("12b"), `hue` its clips' colour
   * (null: none picked), `idleHue` the colour of any other line's chip (null: the line's own; DaVinci green with
   * green clips), `fields` its lock, speed, gain and fades, to put in the bar.
   */
  /** Edit timing under the page's own row (its panels, name and Done, 2026-12-26): no name and no Done in the bar here. */
  bareBar?: boolean;
  /** Asks for a dub line to be picked and gone to, from the page's list of lines; `n` counts the asks, so the same line can be asked for again. */
  pickRequest?: { key: string; n: number; play?: boolean } | null;
  /** Told whether clips have a colour per line, so the page's list matches them. */
  onClipsByLine?: (on: boolean) => void;
  /** The places the user listened at, to go back to: ← beside the magnet, Alt + ← and →. */
  played?: PlayedControl;
  /** Told how tall the ruler and the tracks are at their own sizes, so the page leaves them that much when it can. */
  onTracksHeight?: (px: number) => void;
  /** The Mixer, open at the lanes' right: the original's and the whole dub's strips, and what comes out; the speakers and the tracks are added here. */
  mixer?: { source: MixStrip; synth: MixStrip; getMain?: () => number } | null;
  lineCard?: (slot: { pickedKey: string | null; label: string | null; hue: string | null; idleHue: string | null; fields: React.ReactNode }) => React.ReactNode;
}> = ({
  bank,
  bankBlob,
  baseReport,
  edits,
  onChange,
  audio,
  projectHistory,
  status,
  live = false,
  onBankAudio,
  onDraft,
  onDragEdits,
  onRetry,
  sourceBuffer,
  runs = null,
  total: sourceTotal,
  targetLanguage,
  currentTime,
  isPlaying,
  getLiveTime,
  onSeek,
  onPlayFrom,
  onClose,
  onPickLine,
  renderTrackHead,
  speakerLanes,
  onOpenTakes,
  onDownloadLine,
  onOpenBackground,
  backgroundKept,
  elApiKey,
  takesUnavailableKeys = [],
  markers = [],
  onMarkersChange,
  trackHeights,
  leadIn = 0,
  onLeadInChange,
  onTrackHeightsChange,
  snap: snapKept,
  lockedLanes,
  onLockedLanesChange,
  onSnapChange,
  extraLanes,
  onVideoMarquee,
  onDropVideo,
  onDropTitle,
  extraTools,
  autoFix,
  transport,
  title = 'Audio edit',
  trackView,
  videoBridge,
  copyDesk,
  lineCard,
  bareBar = false,
  pickRequest = null,
  onClipsByLine,
  onTracksHeight,
  mixer = null,
  played,
}) => {
  const [showHelp, setShowHelp] = useState(false);
  const compactVideo = extraLanes !== undefined;
  /** Edit timing's sync tools in the toolbar (zoom to the picked line, overlaps): not in Video edit. */
  const fullTools = !compactVideo;
  const [timelineView, setTimelineView] = useState<Record<string, unknown>>(() => readTimelineView(compactVideo ? TIMELINE_VIEW_KEY : EDIT_TIMING_VIEW_KEY));
  useEffect(() => {
    try {
      localStorage.setItem(compactVideo ? TIMELINE_VIEW_KEY : EDIT_TIMING_VIEW_KEY, JSON.stringify(timelineView));
    } catch {
      // Preferences still apply to the open editor.
    }
  }, [compactVideo, timelineView]);
  const isShown = (key: string, shownByDefault = false) => {
    const saved = timelineView[key];
    return typeof saved === 'boolean' ? saved : shownByDefault;
  };
  // Video edit has no lane checkboxes: video and captions always, texts and looks when there is one, or when their kind is picked.
  const visibleExtraLanes = extraLanes?.filter(({ key, visibility, kind }) => !visibility || (compactVideo ? visibility.shownByDefault || (kind && trackView ? isTrackShown(trackView.value, { key: extraHeightKey(key), kind, off: true }) : false) : isShown(key, visibility.shownByDefault)));
  /*
   * Video edit folds lanes that go together into one row each: the text
   * lanes (T1, Person, T2) and the dub (the Original, its links and the
   * speakers' lanes). Folded until opened; kept with the view.
   */
  // With Tracks shown, only the kind picked, or only the tracks left in sight, are on the timeline (All: every one); its groups start open.
  const tv = compactVideo ? trackView : undefined;
  const foldKey = tv ? 'vfold' : 'fold';
  const isFolded = (id: string) => compactVideo && isShown(`${foldKey}:${id}`, !tv);
  /** Picks a view; one kind's groups, folded by hand, open again with it. */
  const pickView = (next: TrackView | null) => {
    if (!tv || next === null) return;
    if (typeof next === 'string' && next !== 'all') setTimelineView((previous) => Object.fromEntries(Object.entries(previous).filter(([key]) => !key.startsWith('vfold:'))));
    tv.onChange(next);
  };
  const setFolded = (ids: string[], folded: boolean) =>
    setTimelineView((previous) => ({ ...previous, ...Object.fromEntries(ids.map((id) => [`${foldKey}:${id}`, folded])) }));
  // Clip colours: DaVinci's green for every sound clip (the start), or a colour per line, picked in ⋯.
  // Video edit since Mock C (2026-12-18); Edit timing too since its Mock B (2026-12-19, docs/edit-timing-video-edit-timeline-mocks.html).
  const clipsByLine = isShown('clipLines', true);
  /** The tracks' volume lines to be worked on (Alt + V): from the start on the Sound page, elsewhere when asked for. Points already there are always seen. */
  const linesKey = videoBridge?.room?.byPage ? 'trackLines:sound' : 'trackLines';
  const linesOn = isShown(linesKey, Boolean(videoBridge?.room?.byPage));
  const toggleLines = () => setTimelineView((previous) => ({ ...previous, [linesKey]: !linesOn }));
  useEffect(() => {
    onClipsByLine?.(clipsByLine);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clipsByLine]);
  // The dub's tracks are never folded: its "Hindi dub · 2" row is gone from Video edit (user, 2026-12-18), as DaVinci has none.
  const dubFolded = false;
  type ExtraItem = { lane: ExtraLane } | { group: string; label: string; lanes: ExtraLane[] };
  const itemsOf = (lanes: ExtraLane[]) => {
    const items: ExtraItem[] = [];
    for (const lane of lanes) {
      const last = items[items.length - 1];
      const group = lane.group;
      if (group && last && 'group' in last && last.group === group.id) last.lanes.push(lane);
      else items.push(group ? { group: group.id, label: group.label, lanes: [lane] } : { lane });
    }
    // A group of one is just its lane.
    return items.flatMap((item): ExtraItem[] => ('group' in item && item.lanes.length < 2 ? item.lanes.map((lane) => ({ lane })) : [item]));
  };
  /** A lane as Tracks shown knows it. */
  const viewLane = (lane: ExtraLane): ViewTrack => ({ key: extraHeightKey(lane.key), kind: lane.kind ?? 'video', ...(lane.visibility && !lane.visibility.shownByDefault && { off: true }) });
  const laneItems = itemsOf((visibleExtraLanes ?? []).filter((lane) => !tv || !lane.kind || isTrackShown(tv.value, viewLane(lane))));
  /** With every track in sight: the timeline keeps the height these ask for, so nothing around it moves when some are put out of sight. */
  const wholeItems = tv && tv.value !== 'all' ? itemsOf((extraLanes ?? []).filter((lane) => !lane.visibility || lane.visibility.shownByDefault)) : laneItems;
  const groupIds = [...laneItems.flatMap((item) => ('group' in item ? [item.group] : [])), ];
  /*
   * Sync links (start-to-start lines between the Original and the dub): Edit timing only, and hidden
   * until asked for from the bar (Mock C, 2026-12-11). Kept per machine.
   */
  const [syncLinksOn, setSyncLinksOn] = useState(() => {
    try {
      return localStorage.getItem(SYNC_LINKS_KEY) === 'on';
    } catch {
      return false;
    }
  });
  const toggleSyncLinks = () =>
    setSyncLinksOn((on) => {
      try {
        localStorage.setItem(SYNC_LINKS_KEY, on ? 'off' : 'on');
      } catch {
        // Still switches for the open editor.
      }
      return !on;
    });
  const showSyncLinks = !compactVideo && syncLinksOn;
  /*
   * Several speakers in Edit timing (Mock B, 2026-12-10): one Dub track by default, its lines
   * coloured by speaker; two lines that play together stack, each half the track's height.
   * "By speaker" brings back a track each. Edit timing and Video edit share the choice
   * (asked for in Video edit too, 2026-12-10).
   */
  const [speakerTracks, setSpeakerTracks] = useState<'one' | 'by'>(() => {
    try {
      return localStorage.getItem(SPEAKER_TRACKS_KEY) === 'by' ? 'by' : 'one';
    } catch {
      return 'one';
    }
  });
  const pickSpeakerTracks = (value: 'one' | 'by') => {
    setSpeakerTracks(value);
    try {
      localStorage.setItem(SPEAKER_TRACKS_KEY, value);
    } catch {
      // Still switches for the open editor.
    }
  };
  const oneTrack = Boolean(speakerLanes) && speakerTracks === 'one';
  /*
   * Several speakers (Mock C, 2026-12-17): the dub's lines take their line's colour, as the
   * Original's clips above do, so one line is one colour in both lanes; a small square in
   * the speaker's colour says who reads it. "Speaker" colours them by voice again.
   */
  const [dubColour, setDubColour] = useState<'line' | 'speaker'>(() => {
    try {
      return localStorage.getItem(DUB_COLOUR_KEY) === 'speaker' ? 'speaker' : 'line';
    } catch {
      return 'line';
    }
  });
  const pickDubColour = (value: 'line' | 'speaker') => {
    setDubColour(value);
    try {
      localStorage.setItem(DUB_COLOUR_KEY, value);
    } catch {
      // Still switches for the open editor.
    }
  };
  const bySpeakerColour = Boolean(speakerLanes) && dubColour === 'speaker';
  const showSpeakerOverview = Boolean(speakerLanes) && !compactVideo && !oneTrack;
  const rate = bank.sampleRate;
  const committed = useMemo(() => edits ?? {}, [edits]);
  const [draft, setDraft] = useState<SyncEdits | null>(null);
  const view = draft ?? committed;

  // History, with the edits as they were when the editor opened at its start.
  const [history, setHistory] = useState<{ entries: { label: string; edits: SyncEdits }[]; at: number }>(() => ({
    entries: [{ label: hasEdits(committed) ? 'Your edits so far' : 'As Sync placed it', edits: committed }],
    at: 0,
  }));
  // What the Undo and Redo buttons step through: the project's history when given.
  const undoAt = projectHistory ? projectHistory.at : history.at;
  const lastSent = useRef<SyncEdits | null | undefined>(edits);
  useEffect(() => {
    // Edits that changed from outside (a new sync) start the history again.
    if (sameEdits(edits, lastSent.current)) return;
    lastSent.current = edits;
    setHistory({ entries: [{ label: 'After Sync again', edits: edits ?? {} }], at: 0 });
  }, [edits]);
  const commit = (next: SyncEdits, label: string, tracks?: AudioTrack[]) => {
    lastSent.current = next;
    setHistory((h) => {
      const entries = [...h.entries.slice(0, h.at + 1), { label, edits: next }].slice(-100);
      return { entries, at: entries.length - 1 };
    });
    // Heard before it is drawn: on a two-hour dub the page takes a fifth of a second to show an edit, and a deleted line spoke on through it.
    onDraftRef.current?.(next);
    onChange(next, label, tracks);
  };
  const goTo = (index: number) => {
    const entry = history.entries[index];
    if (!entry || index === history.at) return;
    lastSent.current = entry.edits;
    setHistory((h) => ({ ...h, at: index }));
    onChange(entry.edits, `Back to: ${entry.label}`);
  };

  /*
   * The bank, opened once per bank: a WAV (as Sync writes it) as its peaks,
   * its samples read from the file when they are needed (playing, drawing
   * zoomed in, finding pauses), so hours of dub never sit in memory whole;
   * anything else decoded whole.
   */
  const [bankBuffer, setBankBuffer] = useState<WaveAudio | null>(null);
  const onBankAudioRef = useRef(onBankAudio);
  onBankAudioRef.current = onBankAudio;
  useEffect(() => {
    // Another bank being read (each retake makes one) is not the timeline closing: its sound comes in a moment.
    if (bankBuffer || !bankBlob) onBankAudioRef.current?.(bankBuffer);
  }, [bankBuffer, !bankBlob]);
  useEffect(() => () => onBankAudioRef.current?.(null), []);
  useEffect(() => {
    setBankBuffer(null);
    if (!bankBlob) return;
    let live = true;
    readWaveAudio(bankBlob)
      .then((audio) => live && setBankBuffer(audio))
      .catch((err) => console.warn('Could not draw the edited lines:', err));
    return () => {
      live = false;
    };
  }, [bankBlob]);
  const bankPeaks = usePeaks(bankBuffer);
  const sourcePeaks = usePeaks(sourceBuffer);
  /** The Original lane's wave: the original as V1 plays it. */
  const lanePeaks = useMemo(() => (runs && sourcePeaks ? arrangePeaks(sourcePeaks, soundRuns(runs)) : sourcePeaks), [sourcePeaks, runs]);
  // Each file on a track, its peaks worked out once per decoded buffer.
  const peaksOfBuffer = useRef(new WeakMap<AudioBuffer, PeakData | null>());
  const filePeaks = useMemo(() => {
    const out: Record<string, PeakData | null> = {};
    for (const [id, buffer] of Object.entries(audio?.buffers ?? {})) {
      if (!peaksOfBuffer.current.has(buffer)) {
        let peaks: PeakData | null = null;
        try {
          peaks = buffer.duration > 0 ? computePeaks(buffer) : null;
        } catch {
          peaks = null;
        }
        peaksOfBuffer.current.set(buffer, peaks);
      }
      out[id] = peaksOfBuffer.current.get(buffer) ?? null;
    }
    return out;
  }, [audio?.buffers]);

  const unitIndexByKey = useMemo(() => new Map(baseReport.units.map((unit, n) => [unit.key, n])), [baseReport]);
  // Measured on the committed edits: a drag moves its parts on every frame, and how they land is worked out once, when it is dropped.
  const measured = useMemo(() => measureEdits(baseReport, bank, committed), [baseReport, bank, committed]);
  const unitByKey = useMemo(() => new Map(measured.units.map((unit) => [unit.key, unit])), [measured]);
  const tolerance = baseReport.tolerance;

  // The bank's lines, then the original once for each clip of it on the dub, then each file once for each clip of it on a track.
  const sourceSeconds = sourceBuffer?.duration || sourceTotal;
  /** Where the original ends on the timeline. */
  const originalEnd = runs ? runsEnd(soundRuns(runs)) : sourceSeconds;
  const tracks = useMemo(() => audio?.tracks ?? [], [audio?.tracks]);
  const trackFiles = useMemo(() => audio?.files ?? {}, [audio?.files]);
  const trackIds = useMemo(() => new Set(tracks.map((track) => track.id)), [tracks]);
  const lines = useMemo(
    () => [
      ...bank.lines,
      ...originalLines(view, sourceSeconds, rate),
      ...audioLines(view, trackFiles, rate).filter((line) => trackIds.has(trackOfLane(line.speaker) ?? '')),
    ],
    [bank, view, sourceSeconds, rate, trackFiles, trackIds]
  );

  // With several speakers: a lane for each, in the order they first speak, and one for clips of the original. Then a lane for each track.
  const multi = Boolean(speakerLanes);
  const speakerNames = useMemo(
    () => (multi ? [...new Set(bank.lines.filter((line) => !line.original).map((line) => line.speaker || 'Speaker'))] : []),
    [multi, bank]
  );
  // One Dub track: every speaker's lines in the lane named '', the clips of the original under it.
  const baseLanes = useMemo(() => (multi ? [...(oneTrack ? [''] : speakerNames), ORIGINAL_SPEAKER] : ['']), [multi, oneTrack, speakerNames]);
  /*
   * Tracks go in one of three places: above the Original, above the dub, or
   * under it (the default). Each place is a group of lanes drawn in its own
   * row; lanes are numbered top to bottom across all three, and each knows
   * its group and its top within that group's row.
   */
  const topTracks = useMemo(() => tracks.filter((track) => placeOf(track) === 'top'), [tracks]);
  const midTracks = useMemo(() => tracks.filter((track) => placeOf(track) === 'aboveDub'), [tracks]);
  const bottomTracks = useMemo(() => tracks.filter((track) => placeOf(track) === 'bottom'), [tracks]);
  const laneNames = useMemo(
    () => [...topTracks, ...midTracks].map((track) => trackLane(track.id)).concat(baseLanes, bottomTracks.map((track) => trackLane(track.id))),
    [topTracks, midTracks, baseLanes, bottomTracks]
  );
  /** Every track Tracks shown knows, top to bottom, and the ones in sight now (Video edit). */
  const viewTracks: ViewTrack[] = tv ? [...(extraLanes ?? []).map(viewLane), ...[SOURCE_ROW_KEY, ...laneNames].map((key): ViewTrack => ({ key, kind: 'audio' }))] : [];
  const inSight = tv ? shownTracks(tv.value, viewTracks) : [];
  const someHidden = Boolean(tv) && tv!.value !== 'all';
  const soundShown = (key: string) => !tv || isTrackShown(tv.value, { key, kind: 'audio' });
  const sourceShown = soundShown(SOURCE_ROW_KEY);
  const soundSig = laneNames.filter(soundShown).join('|');
  // The tracks left in sight were all deleted: every track again, not an empty timeline.
  const noneLeft = someHidden && typeof tv!.value !== 'string' && inSight.length === 0;
  useLayoutEffect(() => {
    if (noneLeft) pickView('all');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noneLeft]);
  const laneGroups = useMemo(
    () => laneNames.map((_, n): LaneGroup => (n < topTracks.length ? 'top' : n < topTracks.length + midTracks.length ? 'mid' : 'main')),
    [laneNames, topTracks.length, midTracks.length]
  );
  /** The dub's own row: one lane or several (speakers, tracks under it). */
  const mainCount = baseLanes.length + bottomTracks.length;
  const laned = mainCount > 1;
  /*
   * Track heights: each track's own size until its bottom edge is dragged.
   * The drag changes `heights` as it goes; the project keeps them when it is let go.
   */
  const [heights, setHeights] = useState<Record<string, number>>(() => trackHeights ?? {});
  const heightsRef = useRef(heights);
  heightsRef.current = heights;
  const heightDrag = useRef<{ key: string; label: string; own: number; y: number; from: number; up: boolean } | null>(null);
  useEffect(() => {
    if (!heightDrag.current) setHeights(trackHeights ?? {});
  }, [trackHeights]);
  // The grip pointed at, lit in the headers and the lanes alike, and what a drag has made of the track.
  const [gripLit, setGripLit] = useState<string | null>(null);
  const [heightTip, setHeightTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const extraOwn = new Map((extraLanes ?? []).map((lane) => [extraHeightKey(lane.key), lane.height]));
  /*
   * Edit timing's tracks grow into the window's spare height (2026-12-11), but only so far: the dub first
   * (it is what is edited) up to FILL_DUB_PX, then the Original up to FILL_SOURCE_PX; what is left stays
   * timeline under them, as in Resolve. A track sized by hand keeps its size and takes none.
   * `extra` is measured after each render (the box under the bar against the tracks' own heights).
   */
  const fillBoxRef = useRef<HTMLDivElement>(null);
  const fillGridRef = useRef<HTMLDivElement>(null);
  const [fill, setFill] = useState({ extra: 0, base: 0 });
  const [fillTick, setFillTick] = useState(0);
  /** Edit timing: the lane for clips of the original stays one line tall until there is one, so the dub has the room (2026-12-26). */
  const noOriginalClips = !Object.keys(view).some(isOriginalClip);
  const thinLane = (key: string) => noOriginalClips && key === ORIGINAL_SPEAKER;
  const ownHeight = (key: string) =>
    thinLane(key) ? MIN_TRACK_PX : extraOwn.get(key) ?? (compactVideo ? (oneTrack && key === '' ? VIDEO_EDIT_ONE_DUB_PX : VIDEO_EDIT_AUDIO_PX) : key === SOURCE_ROW_KEY ? SOURCE_ROW_PX : key === '' ? (oneTrack ? ONE_DUB_LANE_PX : !multi ? DUB_LANE_PX : LANE_PX) : LANE_PX);
  // How much of the spare height each track takes: dub lanes first, then the Original, each up to its cap.
  const fillGiven = new Map<string, number>();
  if (!compactVideo && !dubFolded && fill.extra > 0) {
    let left = fill.extra;
    const dubCap = baseLanes.filter((key) => !thinLane(key)).length > 1 ? FILL_LANE_PX : FILL_DUB_PX;
    // Speakers' tracks share it evenly, not the first one taking it all.
    const dubLanes = baseLanes.filter((key) => heights[key] === undefined && !thinLane(key));
    [...dubLanes, SOURCE_ROW_KEY].forEach((key, i) => {
      if (heights[key] !== undefined || left <= 0) return;
      const share = i < dubLanes.length ? Math.ceil(left / (dubLanes.length - i)) : left;
      const give = Math.min(share, Math.max(0, (key === SOURCE_ROW_KEY ? FILL_SOURCE_PX : dubCap) - ownHeight(key)));
      if (give > 0) fillGiven.set(key, give);
      left -= give;
    });
  }
  const fillOf = (key: string) => fillGiven.get(key) ?? 0;
  const fillTotal = [...fillGiven.values()].reduce((sum, px) => sum + px, 0);
  /** A drag keeps a track within its kind's limits: picture, caption and text tracks go thinner. */
  const clampHeight = (key: string, px: number) =>
    key.startsWith('x:') ? Math.round(clamp(px, MIN_EXTRA_PX, MAX_TRACK_PX)) : compactVideo ? clampTrackHeight(px) : Math.round(clamp(px, MIN_TRACK_PX, MAX_EDIT_TRACK_PX));
  /*
   * Video edit: every track in sight (Mock A, 2026-12-30, services/trackFit.ts). While a track's edge is dragged
   * the others and the divider hold still, so the edge stays under the hand; they fit again when it is let go.
   */
  const kindOfItem = (item: ExtraItem) => ('lane' in item ? item.lane.kind : item.lanes[0]?.kind);
  const partOf = (captions: boolean, all = laneItems) => {
    const items = compactVideo ? all.filter((item) => (kindOfItem(item) === 'captions') === captions) : [];
    const lanes = items.flatMap((item) => ('lane' in item ? [item.lane] : isFolded(item.group) ? [] : item.lanes));
    const heads = items.reduce((sum, item) => sum + ('lane' in item ? 0 : isFolded(item.group) ? GROUP_FOLDED_PX : GROUP_OPEN_PX), 0);
    return { any: items.length > 0, keys: lanes.map((lane) => extraHeightKey(lane.key)), extra: items.length > 0 ? heads + PART_STRIP_PX : 0 };
  };
  const captionPart = partOf(true);
  const videoPart = partOf(false);
  const wholeSound = compactVideo ? [...(dubFolded ? [] : [SOURCE_ROW_KEY]), ...laneNames.filter((name) => !(dubFolded && baseLanes.includes(name)))] : [];
  const soundKeys = wholeSound.filter(soundShown);
  const leastHeight = (key: string) =>
    Math.min(ownHeight(key), key === extraHeightKey('video') ? 34 : key === extraHeightKey('captions') ? 24 : key.startsWith('x:') ? MIN_EXTRA_PX : key === '' ? 42 : baseLanes.includes(key) && key !== ORIGINAL_SPEAKER ? 36 : MIN_TRACK_PX);
  const fitOf = (key: string): FitTrack => ({ key, own: ownHeight(key), least: leastHeight(key), ...(heights[key] !== undefined && { kept: clampHeight(key, heights[key]) }) });
  const [captionsPx, setCaptionsPx] = useState<number | null>(() => {
    try {
      const px = Number(localStorage.getItem(CAPTIONS_PART_KEY));
      return px > 0 ? px : null;
    } catch {
      return null;
    }
  });
  /** With some tracks out of sight, how tall the others may grow. The Sound page's own start, all of its sound, stays as it is. */
  const mostHeight = (key: string) =>
    Math.max(ownHeight(key), key === extraHeightKey('video') ? 120 : key === extraHeightKey('captions') ? (captionsPx === null ? 64 : 0) : key.startsWith('x:video-track-') ? 84 : key.startsWith('x:') ? 48 : key === '' ? 170 : 150);
  const growing = someHidden && !(videoBridge?.room?.byPage && tv!.value === 'audio');
  const fitting = [...captionPart.keys, ...videoPart.keys, ...soundKeys].map((key): FitTrack => (growing ? { ...fitOf(key), most: mostHeight(key) } : fitOf(key)));
  /** What is between the tracks: the strips over each part, open and folded groups' rows, the dividers. */
  const betweenOf = (captions: { any: boolean; extra: number }, video: { any: boolean; extra: number }, sound: boolean) =>
    captions.extra + video.extra + (captions.any && video.any ? DIVIDER_PX : 0) + (captions.any || video.any ? DIVIDER_PX : 0) + (sound ? SOUND_FOOT_PX : 0);
  const betweenTracks = betweenOf(captionPart, videoPart, soundKeys.length > 0);
  /** The same for every track, in sight or not: what the timeline's height is made by. */
  const wholeCaptions = someHidden ? partOf(true, wholeItems) : captionPart;
  const wholeVideo = someHidden ? partOf(false, wholeItems) : videoPart;
  const wholeFitting = someHidden ? [...wholeCaptions.keys, ...wholeVideo.keys, ...wholeSound].map(fitOf) : fitting;
  const wholeBetween = someHidden ? betweenOf(wholeCaptions, wholeVideo, wholeSound.length > 0) : betweenTracks;
  const [tracksRoom, setTracksRoom] = useState({ height: 0, chrome: 130 });
  const roomGiven = videoBridge?.room;
  const roomNow = roomGiven?.dragged && tracksRoom.height > 0 ? tracksRoom.height : roomForTracks(wholeFitting, wholeBetween, { body: roomGiven?.body ?? 0, chrome: tracksRoom.chrome, stage: roomGiven?.stage ?? 0 });
  const heldFit = useRef<{ room: number; tracks: Map<string, number>; at: number } | null>(null);
  const fitNow = compactVideo && roomGiven ? (heightDrag.current && heldFit.current) || { room: roomNow, tracks: fitTracks(fitting, roomNow - betweenTracks), at: 0 } : null;
  /** A track's size before anyone drags it: its own, plus its share of the window's spare height; in Video edit, what fits. */
  const fittedHeight = (key: string) => (heights[key] === undefined ? fitNow?.tracks.get(key) : undefined) ?? ownHeight(key) + fillOf(key);
  const heightOf = (key: string) => (heights[key] === undefined ? fitNow?.tracks.get(key) : undefined) ?? clampHeight(key, heights[key] ?? ownHeight(key)) + fillOf(key);
  /** A picture, caption or text lane's height: its own, or where it was dragged (Video edit). */
  const extraHeight = (lane: ExtraLane) => (compactVideo ? heightOf(extraHeightKey(lane.key)) : lane.height);
  // The speakers' lanes of a folded dub take no room; the tracks under them stay.
  const laneHeights = useMemo(() => laneNames.map((name) => ((dubFolded && baseLanes.includes(name)) || !soundShown(name) ? 0 : heightOf(name))), [laneNames, soundSig, multi, heights, dubFolded, baseLanes, fillTotal, noOriginalClips, fitNow && [...fitNow.tracks.values()].join()]);
  // Measure the spare height only when the box or its tracks change size (the watcher below ticks), never on
  // every draw: a drag redraws each frame, and reading layout then would force it each frame.
  useLayoutEffect(() => {
    const box = fillBoxRef.current;
    const grid = fillGridRef.current;
    if (compactVideo || !box || !grid) return;
    const base = grid.offsetHeight - fillTotal;
    const extra = Math.max(0, Math.floor(box.clientHeight - base));
    setFill((was) => (Math.abs(was.extra - extra) < 2 && was.base === base ? was : { extra, base }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fillTick, compactVideo]);
  useEffect(() => {
    if (!compactVideo && fill.base > 0) onTracksHeight?.(fill.base);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fill.base, compactVideo]);
  // Watch the box and tracks shown now: the panel may draw them anew (loading, then the lanes), so follow each new one.
  const fillWatch = useRef<{ box: Element | null; grid: Element | null; watch: ResizeObserver | null }>({ box: null, grid: null, watch: null });
  useEffect(() => {
    const seen = fillWatch.current;
    const box = compactVideo ? null : fillBoxRef.current;
    const grid = compactVideo ? null : fillGridRef.current;
    if (seen.watch && seen.box === box && seen.grid === grid) return;
    seen.watch?.disconnect();
    seen.box = box;
    seen.grid = grid;
    seen.watch = box && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => setFillTick((n) => n + 1)) : null;
    if (box) seen.watch?.observe(box);
    if (grid) seen.watch?.observe(grid);
  });
  useEffect(
    () => () => {
      // Forget what was watched too, so a remount (React's dev double run) watches again.
      const seen = fillWatch.current;
      seen.watch?.disconnect();
      seen.watch = null;
      seen.box = null;
      seen.grid = null;
    },
    []
  );
  const sourceHeight = heightOf(SOURCE_ROW_KEY);
  /** Each lane's top inside its own group's row. */
  const laneTops = useMemo(
    () => laneHeights.map((_, n) => laneHeights.slice(0, n).reduce((sum, h, k) => sum + (laneGroups[k] === laneGroups[n] ? h : 0), 0)),
    [laneHeights, laneGroups]
  );
  const groupHeight = (group: LaneGroup) => laneHeights.reduce((sum, h, n) => sum + (laneGroups[n] === group ? h : 0), 0);
  const lanesHeight = groupHeight('main');
  /** Whether a lane draws with lane geometry: always outside the dub's row, there only with several lanes. */
  const lanedAt = (n: number) => laneGroups[n] !== 'main' || laned;
  const laneIndex = useMemo(() => {
    const index = new Map(laneNames.map((name, n) => [name, n]));
    // One Dub track: each speaker's lines go to it.
    if (oneTrack) speakerNames.forEach((name) => index.set(name, index.get('') ?? 0));
    return index;
  }, [laneNames, oneTrack, speakerNames]);
  const laneOfChunk = (chunk: Chunk) => laneIndex.get(chunk.lane) ?? 0;
  const trackById = useMemo(() => new Map(tracks.map((track) => [track.id, track])), [tracks]);

  const chunks: Chunk[] = useMemo(() => {
    const out: Chunk[] = [];
    let clips = 0;
    // Use original: a line with a clip of the original in its place is not drawn; the clip is, on the line's own lane.
    const speakerOf = new Map(lines.map((line) => [line.key, line.speaker]));
    const stoodIn = new Set<string>();
    for (const [key, edit] of Object.entries(view)) if (isOriginalClip(key) && edit.standsFor && speakerOf.has(edit.standsFor.line)) stoodIn.add(edit.standsFor.line);
    lines.forEach((line, n) => {
      if (stoodIn.has(line.key)) return;
      const parts = [...partsOf(view, line, rate)].sort((a, b) => a.start - b.start);
      const original = Boolean(line.original);
      const fileId = view[line.key]?.audio?.file;
      const file = fileId ? { id: fileId, name: trackFiles[fileId]?.name ?? 'Audio', lineOf: trackFiles[fileId]?.lineOf } : undefined;
      const standsFor = original && speakerOf.has(view[line.key]?.standsFor?.line ?? '') ? view[line.key]!.standsFor!.line : undefined;
      const unitIndex = original ? -1 : unitIndexByKey.get(line.key) ?? n;
      const standNumber = standsFor !== undefined ? unitIndexByKey.get(standsFor) : undefined;
      // A clip of the original is O1, O2… in the order they were made, or "4 · Original" in place of line 4; a clip on a track goes by its file's name.
      const name = file ? file.name : standNumber !== undefined ? `${standNumber + 1} · Original` : original ? `O${++clips}` : `${unitIndex + 1}`;
      parts.forEach((part, k) =>
        out.push({
          key: line.key,
          line: n,
          original,
          file,
          unit: original ? undefined : unitByKey.get(line.key),
          unitIndex,
          part,
          label: `${name}${parts.length > 1 ? `${file || standsFor !== undefined ? ' ' : ''}${'abcdefghijklmnopqrstuvwxyz'[k] ?? `.${k + 1}`}` : ''}`,
          lane: file ? line.speaker : !multi ? '' : standsFor !== undefined ? speakerOf.get(standsFor) || 'Speaker' : original ? ORIGINAL_SPEAKER : line.speaker || 'Speaker',
          standsFor,
        })
      );
    });
    return out.sort((a, b) => a.part.start - b.part.start);
  }, [lines, view, rate, unitIndexByKey, unitByKey, multi, trackFiles]);

  /*
   * A locked track, as DaVinci Resolve's: its clips cannot be picked, moved,
   * trimmed or cut by hand, and nothing is put on it. The dub's own lanes lock
   * together, as they ripple together. Sync, retakes and Auto-fix still work.
   */
  const lockSet = useMemo(() => new Set(lockedLanes ?? []), [lockedLanes]);
  const lockKeyOf = (lane: string) => (isTrackLane(lane) ? lane : DUB_LOCK);
  const dubLocked = lockSet.has(DUB_LOCK);
  const trackLocked = (id: string | null) => id !== null && lockSet.has(trackLane(id));
  const lockedParts = useMemo(() => new Set(lockSet.size === 0 ? [] : chunks.filter((c) => lockSet.has(lockKeyOf(c.lane))).map((c) => c.part.id)), [chunks, lockSet]);
  const lockName = (key: string) => (key === DUB_LOCK ? 'The dub' : trackById.get(trackOfLane(key) ?? '')?.name ?? 'The track');
  const sayLocked = (key: string) => say(`${lockName(key)} is locked: unlock it (the padlock on its name) to change it.`);
  const toggleLock = (key: string) => {
    if (!onLockedLanesChange) return;
    const on = !lockSet.has(key);
    // Locks of tracks since deleted go too.
    onLockedLanesChange([...[...lockSet].filter((k) => k !== key && (k === DUB_LOCK || trackById.has(trackOfLane(k) ?? ''))), ...(on ? [key] : [])]);
    say(on ? `${lockName(key)} is locked: nothing on it moves, trims or cuts by hand.` : `${lockName(key)} is unlocked.`);
  };

  const total = useMemo(() => Math.max(sourceTotal, ...chunks.map((c) => partEnd(c.part)), 1), [sourceTotal, chunks]);
  const mediaEnd = extraLanes?.reduce((end, lane) => Math.max(end, lane.mediaEnd ?? 0), total) ?? total;
  // Keep the scale steady under the pointer until a clip drag is committed.
  const settledMediaEnd = useRef(mediaEnd);
  useLayoutEffect(() => {
    if (!draft) settledMediaEnd.current = mediaEnd;
  }, [draft, mediaEnd]);
  const viewEnd = compactVideo && draft ? settledMediaEnd.current : mediaEnd;
  // How far a clip held at the right edge has carried the timeline on, while it is dragged (DaVinci: no end to it).
  const [dragReach, setDragReach] = useState(0);
  /** How this timeline was left when another project was opened, for one gone back to. */
  const viewPage = `${videoBridge ? 'video' : 'audio'}:${copyDesk?.timeline ?? 'main'}`;
  const [left] = useState(() => viewToRestore(copyDesk?.project, viewPage));
  // The lead-in while everything is dragged: shown at once, saved on the drop.
  const [leadDraft, setLeadDraft] = useState<number | null>(null);
  const zoom = useTimelineZoom(viewEnd, currentTime, { smoothScroll: true, endGutter: compactVideo ? VIDEO_END_GUTTER : TIMING_END_GUTTER, runway: timelineRunway(viewEnd), reach: draft ? dragReach : 0, zoomOutPast: ZOOM_OUT_PAST, playing: isPlaying, lead: leadDraft ?? leadIn });
  const openOn = useRef(videoBridge?.openOn ?? null);
  useLayoutEffect(() => {
    // A project gone back to: the stretch that was on screen when it was left.
    if (left?.seconds && left.start !== undefined) return zoom.zoomTo(left.seconds, left.start, 0);
    const at = openOn.current;
    if (at && at.end - at.start < viewEnd * 0.6) zoom.zoomTo((at.end - at.start) * 1.08, at.start, 0);
    // Once, as it opens: from then on the zoom is the user's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const splitBoxRef = useRef<HTMLDivElement>(null);
  // The divider under the subtitle tracks moves too, as DaVinci's (user, 2026-12-24): their part's height, kept per machine.
  const captionsPartRef = useRef<HTMLDivElement>(null);
  const captionsDrag = useRef<{ y: number; from: number } | null>(null);
  const resizeCaptions = (px: number | null) => {
    const room = captionsPartRef.current?.parentElement?.clientHeight ?? 0;
    const next = px === null ? null : Math.round(clamp(px, MIN_CAPTIONS_PART_PX, Math.max(MIN_CAPTIONS_PART_PX, room - 5 - MIN_PICTURE_PART_PX)));
    setCaptionsPx(next);
    try {
      if (next === null) localStorage.removeItem(CAPTIONS_PART_KEY);
      else localStorage.setItem(CAPTIONS_PART_KEY, String(next));
    } catch {
      // Not kept: it holds until the window closes.
    }
  };
  /** Where the divider between the picture's tracks and the sound's is: after the picture's, and as far from there as this project's was dragged. */
  const [splitMoved, setSplitMoved] = useState<number | null>(null);
  const splitDrag = useRef<{ y: number; from: number } | null>(null);
  const partHeight = (part: { keys: string[]; extra: number }) => (part.keys.length > 0 || part.extra > 0 ? part.extra + part.keys.reduce((sum, key) => sum + heightOf(key), 0) : 0);
  const picturesHeight = (captionPart.any ? (videoPart.any ? captionsPx : null) ?? partHeight(captionPart) : 0) + partHeight(videoPart) + (captionPart.any && videoPart.any ? DIVIDER_PX : 0);
  const soundHeight = soundKeys.length > 0 ? soundKeys.reduce((sum, key) => sum + heightOf(key), SOUND_FOOT_PX) : 0;
  const splitRoom = (fitNow?.room ?? 0) - DIVIDER_PX;
  const splitAuto = dividerAt(picturesHeight, soundHeight, splitRoom);
  const dividerNow = heightDrag.current && heldFit.current ? heldFit.current.at : dividerAt(picturesHeight, soundHeight, splitRoom, splitMoved ?? (someHidden ? undefined : heights[DIVIDER_KEY]) ?? 0);
  if (fitNow && !heightDrag.current) heldFit.current = { ...fitNow, at: dividerNow };
  /** The divider let go `moved` px from its own place; there, the project keeps nothing. */
  const keepSplit = (moved: number) => {
    // With some tracks out of sight it is only for now: the project keeps the one of every track.
    if (someHidden) return setSplitMoved(moved === 0 ? null : dividerAt(picturesHeight, soundHeight, splitRoom, moved) - splitAuto);
    setSplitMoved(null);
    const { [DIVIDER_KEY]: _was, ...rest } = heightsRef.current;
    // What was really shown: a drag past the end is not kept as one.
    const by = dividerAt(picturesHeight, soundHeight, splitRoom, moved) - splitAuto;
    saveHeights(Math.abs(by) < 3 ? rest : { ...rest, [DIVIDER_KEY]: by });
  };
  const viewSig = tv ? JSON.stringify(tv.value) : '';
  useLayoutEffect(() => setSplitMoved(null), [viewSig]);
  // The tracks' box as it is, for a border dragged by hand, and what the timeline takes besides it.
  const tracksBox = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = tracksBox.current;
    const root = rootRef.current;
    if (!compactVideo || !box || !root || typeof ResizeObserver === 'undefined') return;
    const read = () => {
      const height = box.offsetHeight;
      const chrome = root.offsetHeight - height;
      if (height > 0) setTracksRoom((was) => (was.height === height && Math.abs(was.chrome - chrome) < 2 ? was : { height, chrome }));
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(box);
    watch.observe(root);
    return () => watch.disconnect();
  }, [compactVideo]);
  /**
   * How tight the bar is, by the timeline's own width and not the window's: the mixer beside it takes some. 1: one row
   * with a shorter slider; 2: too narrow for one row, so the zoom always has the second.
   */
  const [barTight, setBarTight] = useState<0 | 1 | 2>(0);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!compactVideo || !root) return;
    const read = () => setBarTight(root.offsetWidth < 880 ? 2 : root.offsetWidth < 1130 ? 1 : 0);
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(read);
    watch.observe(root);
    return () => watch.disconnect();
  }, [compactVideo]);
  const sizedByHand = Boolean(fitNow) && (Boolean(roomGiven?.dragged && !roomGiven.byPage) || captionsPx !== null || heights[DIVIDER_KEY] !== undefined || wholeFitting.some((t) => t.kept !== undefined));
  /** Every track in sight again: what was sized by hand let go. */
  const fitAllTracks = () => {
    const next = { ...heightsRef.current };
    for (const key of [DIVIDER_KEY, ...wholeFitting.map((t) => t.key)]) delete next[key];
    saveHeights(next);
    resizeCaptions(null);
    roomGiven?.onFit();
  };
  // The video lanes already listen for the wheel (time, and zoom with Ctrl). The ruler and the audio lanes too;
  // the heads don't, so a wheel over the track names still moves the tracks up and down.
  const forwardWheel = useRef(zoom.onLanesWheel);
  forwardWheel.current = zoom.onLanesWheel;
  useEffect(() => {
    const box = splitBoxRef.current;
    if (!compactVideo || !box) return;
    const wheel = (e: WheelEvent) => {
      if (e.target instanceof Element && e.target.closest('[data-clock-wheel]')) forwardWheel.current(e);
    };
    box.addEventListener('wheel', wheel, { passive: false });
    return () => box.removeEventListener('wheel', wheel);
  }, [compactVideo]);
  const { windowStart, windowSeconds, scrollEnd, ahead, behind } = zoom;
  /** From afar the lines are drawn joined into passages (Mock B, 2026-12-27): picked one by one as ever, but none is trimmed or dragged by itself. */
  const lineSpans = useMemo(() => baseReport.units.map((u) => ({ from: u.srcStart, to: u.srcEnd })), [baseReport]);
  const farView = useFarView(lineSpans, windowSeconds, zoom.lanesRef);
  const pct = (t: number) => ((t - windowStart) / windowSeconds) * 100;
  const playheadRef = useWindowPlayheads({
    reportedTime: currentTime,
    isPlaying,
    getLiveTime,
    windowStart,
    windowSeconds,
    follow: zoom.follow,
    onFollow: zoom.followTo,
    glideTo: zoom.glideTo,
    view: zoom,
  });
  // Play follows the playhead again, after a scroll or zoom by hand stopped it.
  useEffect(() => {
    if (isPlaying) zoom.setFollow(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying]);

  // Open on about twenty seconds around the playhead, so lines are big enough to edit.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || total <= 25) return;
    opened.current = true;
    zoom.zoomTo(20, currentTime, 0.25);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total]);

  /** Blade: a click cuts the line there, as DaVinci Resolve's blade. Off, every drag edits by where it starts. */
  const [ownBlade, setOwnBlade] = useState(false);
  // In Video edit the window holds the Blade, so one B cuts on every track.
  const blade = videoBridge ? videoBridge.blade : ownBlade;
  const setBlade = (on: boolean | ((was: boolean) => boolean)) => {
    const next = typeof on === 'function' ? on(blade) : on;
    if (videoBridge) videoBridge.setBlade(next);
    else setOwnBlade(next);
  };
  /** Video edit's Blade: where the pointer is, drawn as a red line down every track. */
  const [bladeAt, setBladeAt] = useState<{ x: number; t: number; on: string | null; all: boolean; cut: { top: number; bottom: number } | null } | null>(null);
  // The timeline moved under a still pointer (scrolled, zoomed, played on): the line comes back with the next move, on its new time.
  useEffect(() => {
    setBladeAt(null);
    if (videoBridge?.bladeT) videoBridge.bladeT.current = null;
  }, [blade, zoom.windowStart, windowSeconds]);
  /** Where a click would cut, and which clip: a thin line down every track, the clip's own part of it solid. */
  const pointBlade = (e: React.PointerEvent<HTMLElement>) => {
    const lanes = zoom.lanesRef.current?.getBoundingClientRect();
    const home = splitBoxRef.current;
    const drop = () => {
      if (videoBridge?.bladeT) videoBridge.bladeT.current = null;
      setBladeAt(null);
    };
    if (!lanes || !home || e.clientX < lanes.left || e.clientX > lanes.right) return drop();
    const perPx = windowSeconds / Math.max(1, lanes.width);
    const from = zoom.viewStart();
    const timeOf = (x: number) => from + (x - lanes.left) * perPx;
    const under = (e.target as Element).closest?.<HTMLElement>('[data-blade], [data-part]') ?? null;
    // Shift: every track is cut there, whatever is under the pointer.
    const all = e.shiftKey && Boolean(videoBridge?.cutAll);
    const box = !all && under && !(under.dataset.part && lockedParts.has(under.dataset.part)) ? under.getBoundingClientRect() : null;
    // Never on the clip's own edge, nor off it: there is nothing to cut there.
    const inside = (t: number) => !box || (t > timeOf(box.left) + 2 * perPx && t < timeOf(box.right) - 2 * perPx);
    const marks = e.altKey ? null : videoBridge?.bladeMarks?.()?.filter((m) => inside(m.t)) ?? null;
    const { t, on } = bladeTime(timeOf(e.clientX), marks, SNAP_PX * perPx, timecodeFps());
    if (videoBridge?.bladeT) videoBridge.bladeT.current = t;
    const edge = home.getBoundingClientRect();
    const pane = under?.closest('[data-track-pane]')?.getBoundingClientRect();
    const top = edge.top + home.clientTop;
    setBladeAt({
      x: lanes.left - edge.left - home.clientLeft + (t - from) / perPx,
      t,
      on,
      all,
      cut: all ? { top: Math.max(19, e.clientY - top - 24), bottom: home.clientHeight } : box && { top: Math.max(box.top, pane?.top ?? box.top) - top, bottom: Math.min(box.bottom, pane?.bottom ?? box.bottom) - top },
    });
  };
  const bladeLine = () =>
    blade && bladeAt && !drag.current?.seam && hover?.zone !== 'rollLeft' && hover?.zone !== 'rollRight' ? (
      <div aria-hidden="true" data-blade-line="" className="absolute top-0 bottom-0 z-[45] pointer-events-none" style={{ left: bladeAt.x }}>
        <span className={`absolute inset-y-0 border-l border-dashed ${bladeAt.on ? 'border-cyan-300/80' : 'border-white/35'}`} />
        {bladeAt.cut && (
          <>
            <span className={`absolute -ml-px w-[2px] shadow-[0_0_0_1px_rgba(0,0,0,0.75)] ${bladeAt.on ? 'bg-cyan-300' : 'bg-white'}`} style={bladeAt.all ? { top: 0, bottom: 0 } : { top: bladeAt.cut.top, height: Math.max(0, bladeAt.cut.bottom - bladeAt.cut.top) }} />
            <span
              data-blade-time=""
              className={`absolute left-1.5 whitespace-nowrap rounded bg-slate-950/95 px-1.5 text-[11px] leading-[17px] font-mono tabular-nums ${bladeAt.on ? 'text-cyan-100' : 'text-white'}`}
              style={{ top: Math.max(0, bladeAt.cut.top - 19) }}
            >
              {formatTimecode(bladeAt.t)}
              {bladeAt.on ? ` · ${bladeAt.on}` : ''}
              {bladeAt.all ? ' · every track' : ''}
            </span>
          </>
        )}
      </div>
    ) : null;
  const [rangeTool, setRangeTool] = useState(false);
  const [takeRange, setTakeRange] = useState<{ from: number; to: number } | null>(null);
  const [rangeWords, setRangeWords] = useState<{ key: string; from: number; to: number; text: string } | null>(null);
  const [aligningRange, setAligningRange] = useState(false);
  const rangeDrag = useRef<{ chunk: Chunk; start: number; end: number } | null>(null);
  const alignmentRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    alignmentRequest.current?.abort();
    rangeDrag.current = null;
    setTakeRange(null);
    setRangeWords(null);
    setAligningRange(false);
    return () => { alignmentRequest.current?.abort(); };
  }, [bank, edits, baseReport]);
  // Snap is the project's when it keeps one (shared with Video edit), so turning it off sticks.
  const scrubHeard = useScrubSound();
  const [snapOwn, setSnapOwn] = useState(true);
  const snap = snapKept ?? snapOwn;
  // Read through refs: the N key's handler may be an older render's.
  const snapLatest = useRef({ on: snap, tell: onSnapChange });
  snapLatest.current = { on: snap, tell: onSnapChange };
  const setSnap = (next: boolean | ((on: boolean) => boolean)) => {
    const now = snapLatest.current;
    const on = typeof next === 'function' ? next(now.on) : next;
    snapLatest.current = { ...now, on };
    setSnapOwn(on);
    now.tell?.(on);
  };
  const [ripple, setRipple] = useState(false);
  /*
   * The picked parts, as in a DAW: a click picks one, Ctrl + click adds or
   * drops one, a drag across empty lane picks every part it touches, Ctrl + A
   * picks all. The last one picked is the one the inspector and the one-line
   * actions (split, join, align) work on; moves, nudges, gain, fades, mute,
   * lock, reset and remove work on all of them.
   */
  const [selectedIds, setPickedIds] = useState<string[]>(() => left?.picks ?? []);
  const viewNow = useRef({ picks: selectedIds, start: windowStart, seconds: windowSeconds });
  viewNow.current = { picks: selectedIds, start: windowStart, seconds: windowSeconds };
  useEffect(() => {
    const id = copyDesk?.project;
    if (!id) return;
    return () => keepView(id, viewPage, viewNow.current);
  }, [copyDesk?.project, viewPage]);
  /** Parts on a locked track are never picked, so nothing that works on what is picked can change them. */
  const setSelectedIds = (next: string[] | ((ids: string[]) => string[])) =>
    setPickedIds((was) => {
      const ids = typeof next === 'function' ? next(was) : next;
      return lockedParts.size > 0 && ids.some((id) => lockedParts.has(id)) ? ids.filter((id) => !lockedParts.has(id)) : ids;
    });
  const selected = selectedIds.length > 0 ? selectedIds[selectedIds.length - 1] : null;
  const setSelected = (id: string | null) => setSelectedIds(id ? [id] : []);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const say = (text: string) => {
    setToast(text);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  };
  useEffect(() => () => void (toastTimer.current && window.clearTimeout(toastTimer.current)), []);

  /** The marker whose note is open. */
  const [editingMarker, setEditingMarker] = useState<string | null>(null);
  /** A marker at `at`, or at the playhead. */
  const addMarker = (at?: number) => {
    if (!onMarkersChange) return;
    const time = at ?? getLiveTime?.() ?? currentTime;
    const near = markers.find((m) => Math.abs(m.time - time) < 0.05);
    if (near) return setEditingMarker(near.id);
    const marker = newMarker(time);
    onMarkersChange(sortMarkers([...markers, marker]));
    setEditingMarker(marker.id);
  };

  /** Pasted from another project: picked once they are on the timeline. */
  const pickWhenHere = useRef<string[]>([]);
  const [pasted, setPasted] = useState(0);
  useEffect(() => {
    const ids = pickWhenHere.current;
    if (ids.length === 0 || !ids.every((id) => chunks.some((c) => c.part.id === id))) return;
    pickWhenHere.current = [];
    setSelectedIds(ids);
  }, [chunks, pasted]);

  const chunkOf = (id: string | null) => (id ? chunks.find((c) => c.part.id === id) ?? null : null);
  const current = chunkOf(selected);
  /** Every picked part, in timeline order. */
  const group = chunks.filter((c) => selectedSet.has(c.part.id));
  /** The line as the chunk plays it: its take, or a copy's own samples. */
  const lineOf = (chunk: Chunk) => partLine(lines[chunk.line], chunk.part);
  const lineSeconds = (chunk: Chunk) => lineOf(chunk).length / rate;
  // A picked part that went away (undo, reset), or whose track was locked, is no longer picked.
  useEffect(() => {
    const still = selectedIds.filter((id) => !lockedParts.has(id) && chunks.some((c) => c.part.id === id));
    if (still.length !== selectedIds.length) setSelectedIds(still);
  }, [selectedIds, chunks, lockedParts]);
  /** An Alt + drag copy is retaken on its own: its id goes with the line's key. */
  const copyIdOf = (chunk: Chunk) => (chunk.part.copy ? chunk.part.id : undefined);
  // An open retake window follows the picked line of the dub, or the picked copy. T or Takes opens it; selecting a range opens it with the words picked.
  const pickedLine = group.length === 1 && current && !current.original ? current : null;
  /** The picked parts of `chunk`'s line, when the line is cut in several: a retake is of them alone. */
  const partsToRetake = (chunk: Chunk) => {
    if (chunk.part.copy || chunks.filter((c) => c.key === chunk.key && !c.part.copy).length < 2) return undefined;
    const ids = group.filter((c) => c.key === chunk.key && !c.part.copy).map((c) => c.part.id);
    return ids.length > 0 ? ids : [chunk.part.id];
  };
  const pickedLineKey = pickedLine ? `${pickedLine.key}\u0000${copyIdOf(pickedLine) ?? partsToRetake(pickedLine)?.join() ?? ''}` : null;
  useEffect(() => {
    if (pickedLine && !rangeTool) onOpenTakes?.(pickedLine.key, undefined, true, copyIdOf(pickedLine), partsToRetake(pickedLine));
  }, [pickedLineKey]);
  const openTakes = () => (current && !current.original ? onOpenTakes?.(current.key, undefined, false, copyIdOf(current), partsToRetake(current)) : say('Pick a line of the dub to retake it'));
  /** How the picked parts are named in the history: "line 4", "clip O1", or "3 lines". */
  const groupName = (list: Chunk[]) => (list.length === 1 ? `${list[0].original ? 'clip' : 'line'} ${list[0].label}` : `${list.length} lines`);

  /** The room a part has: from the end of the part before it to the start of the one after, ignoring parts it already overlaps, and `over`. */
  const roomOf = (id: string, among: Chunk[] = chunks, over?: Set<string>) => {
    const me = among.find((c) => c.part.id === id);
    if (!me) return { lo: 0, hi: total };
    const start = me.part.start;
    const end = partEnd(me.part);
    let lo = 0;
    let hi = Math.max(total, end) + 600;
    for (const other of among) {
      // Each lane's lines make room only for their own: two speakers on their own tracks may talk at once.
      if (other.part.id === id || other.part.muted || over?.has(other.part.id) || laneOfChunk(other) !== laneOfChunk(me)) continue;
      const oEnd = partEnd(other.part);
      if (oEnd <= start + 1e-6) lo = Math.max(lo, oEnd);
      else if (other.part.start >= end - 1e-6) hi = Math.min(hi, other.part.start);
    }
    return { lo, hi };
  };

  /**
   * Where audible parts of one lane play over each other, as REAPER draws it:
   * the stretch both cover, and the two parts. Both are heard there (the render
   * mixes them, server/lib/syncRender.js); nothing is cut.
   */
  const overlaps = useMemo(() => {
    const out: { from: number; to: number; lane: number; a: Chunk; b: Chunk }[] = [];
    const audible = chunks.filter((c) => !c.part.muted);
    audible.forEach((a, i) => {
      const aEnd = partEnd(a.part);
      for (let j = i + 1; j < audible.length && audible[j].part.start < aEnd - 1e-6; j++) {
        const b = audible[j];
        if (laneOfChunk(b) !== laneOfChunk(a)) continue;
        out.push({ from: b.part.start, to: Math.min(aEnd, partEnd(b.part)), lane: laneOfChunk(a), a, b });
      }
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chunks, laneIndex]);
  /**
   * One Dub track: the lines that play over another line, each with its half of the
   * track (0 the top, 1 the bottom), so both stay seen and can be picked. The rest
   * take the whole height.
   */
  const stacked = useMemo(() => {
    const out = new Map<string, 0 | 1>();
    if (!oneTrack) return out;
    const lane = laneIndex.get('') ?? -1;
    let active: Chunk[] = [];
    for (const c of chunks.filter((chunk) => laneOfChunk(chunk) === lane).sort((a, b) => a.part.start - b.part.start)) {
      active = active.filter((p) => partEnd(p.part) > c.part.start + 1e-6);
      const under = active[active.length - 1];
      if (under) {
        if (!out.has(under.part.id)) out.set(under.part.id, 0);
        out.set(c.part.id, out.get(under.part.id) === 0 ? 1 : 0);
      }
      active.push(c);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oneTrack, chunks, laneIndex]);
  /** What `ids` play over now, for the drag's readout: "line 12 (0.40 s)". */
  const overlapsOf = (ids: Set<string>) =>
    overlaps
      .filter((o) => ids.has(o.a.part.id) !== ids.has(o.b.part.id))
      .map((o) => `${(ids.has(o.a.part.id) ? o.b : o.a).original ? 'clip' : 'line'} ${(ids.has(o.a.part.id) ? o.b : o.a).label} (${(o.to - o.from).toFixed(2)} s)`);

  const snapTargets = useMemo(() => {
    const list: SnapTarget[] = [];
    baseReport.units.forEach((unit, n) => {
      if (unit.cutAway) return;
      list.push({ t: unit.srcStart, kind: 'start', label: `original ${n + 1} start` }, { t: unit.srcEnd, kind: 'end', label: `original ${n + 1} end` });
    });
    return list;
  }, [baseReport]);
  /** The music's beats, on the ruler and for the magnet: of the tracks whose menu turned them on. */
  const beatClips = useMemo(() => chunks.flatMap((c) => (c.file && trackOfLane(c.lane) ? [{ track: trackOfLane(c.lane)!, file: c.file.id, part: c.part }] : [])), [chunks]);
  const beats = useBeats(beatClips, tracks, audio?.buffers);
  const laneRef = useRef<HTMLDivElement>(null);
  /** The rows of tracks above the Original and above the dub; the dub's own row is laneRef. */
  const topRowRef = useRef<HTMLDivElement>(null);
  const midRowRef = useRef<HTMLDivElement>(null);
  const originalRowRef = useRef<HTMLDivElement>(null);
  const rowOf = (group: LaneGroup) => (group === 'top' ? topRowRef : group === 'mid' ? midRowRef : laneRef).current;
  /** Where lane `n` is on screen, top and bottom. */
  const laneSpan = (n: number) => {
    const r = rowOf(laneGroups[n])?.getBoundingClientRect();
    const top = (r?.top ?? 0) + (lanedAt(n) ? laneTops[n] : 0);
    return { top, bottom: top + (lanedAt(n) ? laneHeights[n] : r?.height ?? 0) };
  };
  /** The lane under `clientY`, or the nearest one; always 0 with one dub lane and no tracks. */
  const laneAt = (clientY: number) => {
    if (laneNames.length <= 1) return 0;
    let best = 0;
    let gap = Infinity;
    for (let n = 0; n < laneNames.length; n++) {
      // A track out of sight is nowhere on screen.
      if (!soundShown(laneNames[n])) continue;
      const { top, bottom } = laneSpan(n);
      if (clientY >= top && clientY < bottom) return n;
      const d = Math.min(Math.abs(clientY - top), Math.abs(clientY - bottom));
      if (d < gap) {
        gap = d;
        best = n;
      }
    }
    return best;
  };
  /** Whether `clientY` is over any lane of any row. */
  const overLanes = (clientY: number) => laneNames.some((_, n) => {
    if (!soundShown(laneNames[n])) return false;
    const { top, bottom } = laneSpan(n);
    return clientY >= top && clientY < bottom;
  });
  const timeAt = (clientX: number) => {
    const r = laneRef.current?.getBoundingClientRect();
    if (!r || !r.width) return zoom.viewStart();
    return zoom.viewStart() + ((clientX - r.left) / r.width) * windowSeconds;
  };
  /**
   * What `times` snap to, within SNAP_PX. Each time names the kinds of target
   * it meets, and the first time that meets one wins, so a moved line's first
   * word lands on an original line's start before its edges are tried. `was`:
   * where a dragged edge or cut began, which never holds it: a trim of a few
   * pixels has to go, also right after a split at the playhead.
   */
  const snapNear = (times: { t: number; kinds: SnapKind[] }[], skip: string | Set<string>, was?: number): { delta: number; at: number; label: string } | null => {
    if (!snap) return null;
    const width = laneRef.current?.getBoundingClientRect().width || 1;
    const reach = (SNAP_PX / width) * windowSeconds;
    const targets: SnapTarget[] = [...snapTargets, { t: currentTime, kind: 'playhead', label: 'playhead' }];
    // Not on the beats of the clip that is dragged: they go with it.
    const goes = (id: string | undefined) => id !== undefined && (typeof skip === 'string' ? id === skip : skip.has(id));
    for (const b of beats.marks) if (!goes(b.part)) targets.push({ t: b.t, kind: 'beat', label: b.bar ? 'bar' : 'beat' });
    for (const c of chunks) {
      if ((typeof skip === 'string' ? c.part.id === skip : skip.has(c.part.id)) || c.part.muted) continue;
      targets.push({ t: c.part.start, kind: 'edge', label: `line ${c.label} start` }, { t: partEnd(c.part), kind: 'edge', label: `line ${c.label} end` });
    }
    for (const time of times) {
      let best: { delta: number; at: number; label: string } | null = null;
      for (const target of targets) {
        if (!time.kinds.includes(target.kind) || (was !== undefined && Math.abs(target.t - was) < 1e-3)) continue;
        const delta = target.t - time.t;
        if (Math.abs(delta) <= reach && (!best || Math.abs(delta) < Math.abs(best.delta))) best = { delta, at: target.t, label: target.label };
      }
      if (best) return best;
    }
    return null;
  };

  // ---- Editing ----

  /** An audio clip's volume line drawn on it (pack 6). Through a ref, so the clips' props stay the same between renders. */
  const volumeRef = useRef<(chunk: Chunk, vol: VolumeKey[] | undefined) => void>(() => {});
  volumeRef.current = (chunk, vol) => {
    if (lockedParts.has(chunk.part.id)) return sayLocked(lockKeyOf(chunk.lane));
    const { vol: _old, ...rest } = chunk.part;
    commit(replacePart(committed, chunk, vol?.length ? { ...rest, vol } : rest), `Set the volume line of ${chunk.file?.name ?? `clip ${chunk.label}`}`);
  };
  const onVolume = React.useCallback((chunk: Chunk, vol: VolumeKey[] | undefined) => volumeRef.current(chunk, vol), []);
  const replacePart = (base: SyncEdits, chunk: Chunk, next: SyncEditPart | null, extra: SyncEditPart[] = []) => {
    const parts = partsOf(base, lineOf(chunk), rate)
      .flatMap((part) => (part.id === chunk.part.id ? (next ? [next] : []) : [part]))
      .concat(extra);
    return withParts(base, chunk.key, parts);
  };

  /**
   * With Snap on, how far `movers` may go of `delta` without playing over
   * another line of the same speaker. One part takes the nearest gap it fits
   * in: it stops against the line it runs into, and goes past once the gap
   * beyond is nearer. Several stop at the first line any of them meets. Lines
   * a part already plays over are let be, as `roomOf` lets them be.
   */
  const unoverlapped = (movers: Chunk[], delta: number, among: Chunk[]) => {
    const ids = new Set(movers.map((c) => c.part.id));
    const blockers = (m: Chunk) =>
      among.filter((o) => !ids.has(o.part.id) && !o.part.muted && laneOfChunk(o) === laneOfChunk(m) && !(o.part.start < partEnd(m.part) - 1e-6 && partEnd(o.part) > m.part.start + 1e-6));
    if (movers.length === 1) {
      const m = movers[0];
      if (m.part.muted) return delta;
      const length = partEnd(m.part) - m.part.start;
      const wanted = Math.max(0, m.part.start + delta);
      const gaps: [number, number][] = [];
      let free = 0;
      for (const o of blockers(m).sort((a, b) => a.part.start - b.part.start)) {
        if (o.part.start > free) gaps.push([free, o.part.start]);
        free = Math.max(free, partEnd(o.part));
      }
      gaps.push([free, Infinity]);
      let best = m.part.start;
      for (const [from, to] of gaps) {
        if (to - from < length - 1e-9) continue;
        const start = clamp(wanted, from, to - length);
        if (Math.abs(start - wanted) < Math.abs(best - wanted)) best = start;
      }
      return best - m.part.start;
    }
    let d = delta;
    for (const m of movers) {
      if (m.part.muted) continue;
      for (const o of blockers(m)) {
        if (d > 0 && o.part.start >= partEnd(m.part) - 1e-6) d = Math.min(d, o.part.start - partEnd(m.part));
        if (d < 0 && partEnd(o.part) <= m.part.start + 1e-6) d = Math.max(d, partEnd(o.part) - m.part.start);
      }
    }
    return d;
  };

  /** What a ripple pushes along: the dub's lanes together, each track on its own. */
  const rippleScope = (c: Chunk) => (isTrackLane(c.lane) ? c.lane : 'dub');

  /**
   * Moves a part by `delta` seconds. Without `rippled` it goes where it is
   * sent, as in REAPER, over its neighbours if need be (stopping only at
   * 0:00), or with Snap on up to them; with it, every part that starts after
   * it goes too.
   */
  const shifted = (base: SyncEdits, chunk: Chunk, delta: number, rippled: boolean, among: Chunk[]) => {
    const start = chunk.part.start;
    if (!rippled) {
      const moved = Math.max(0, start + (snap ? unoverlapped([chunk], delta, among) : delta));
      return { edits: replacePart(base, chunk, { ...chunk.part, start: moved }), moved: moved - start, blocked: Math.abs(moved - start - delta) > 1e-6 };
    }
    const { lo } = roomOf(chunk.part.id, among);
    const d = Math.max(delta, lo - start);
    let next = replacePart(base, chunk, { ...chunk.part, start: start + d });
    for (const other of among) {
      if (other.part.id === chunk.part.id || other.part.start <= start + 1e-9 || rippleScope(other) !== rippleScope(chunk)) continue;
      const parts = partsOf(next, lineOf(other), rate).map((part) => (part.id === other.part.id ? { ...part, start: Math.max(0, part.start + d) } : part));
      next = withParts(next, other.key, parts);
    }
    return { edits: next, moved: d, blocked: Math.abs(d - delta) > 1e-6 };
  };

  /**
   * Moves several parts by the same `delta`: freely, stopping only at 0:00,
   * or with Snap on at the first line they meet; with `rippled`, every part
   * after the first of them goes too, as far as the parts before them allow.
   */
  const shiftedMany = (base: SyncEdits, movers: Chunk[], delta: number, rippled: boolean, among: Chunk[]) => {
    if (movers.length === 1) return shifted(base, movers[0], delta, rippled, among);
    const first = Math.min(...movers.map((c) => c.part.start));
    const ids = new Set(movers.map((c) => c.part.id));
    const scopes = new Set(movers.map(rippleScope));
    const moving = rippled ? among.filter((c) => ids.has(c.part.id) || (c.part.start > first + 1e-9 && scopes.has(rippleScope(c)))) : movers;
    const movingIds = new Set(moving.map((c) => c.part.id));
    const staying = among.filter((c) => !movingIds.has(c.part.id));
    let low = -first;
    if (rippled) for (const m of moving) low = Math.max(low, roomOf(m.part.id, [...staying, m]).lo - m.part.start);
    const d = !rippled && snap ? unoverlapped(movers, Math.max(delta, low), among) : Math.max(delta, low);
    let next = base;
    for (const m of moving) next = replacePart(next, m, { ...m.part, start: Math.max(0, m.part.start + d) });
    return { edits: next, moved: d, blocked: Math.abs(d - delta) > 1e-6 };
  };

  /** The dub lines captions at `spans` sit on, by more than a graze: linked, they move together, as in Resolve. */
  const chunksUnder = (spans: { from: number; to: number }[]) =>
    chunks.filter(
      (c) =>
        !c.original &&
        !c.file &&
        spans.some((s) => {
          const overlap = Math.min(s.to, partEnd(c.part)) - Math.max(s.from, c.part.start);
          return overlap > Math.min(0.05, (s.to - s.from) / 2);
        })
    );

  /** `change` applied to every part in `list`, one after another, so two parts of one line both change. */
  const changeAll = (base: SyncEdits, list: Chunk[], change: (part: SyncEditPart) => SyncEditPart | null) =>
    list.reduce((next, c) => replacePart(next, c, change(c.part)), base);

  const splitAt = (base: SyncEdits, chunk: Chunk, t: number): SyncEdits | null => {
    const part = chunk.part;
    if (t - part.start < MIN_PART_SECONDS || partEnd(part) - t < MIN_PART_SECONDS) return null;
    const at = part.from + (t - part.start) * part.rate;
    const left: SyncEditPart = { ...part, to: at, fadeOut: 0 };
    const right: SyncEditPart = { ...part, id: newPartId(chunk.key), start: t, from: at, fadeIn: 0 };
    return replacePart(base, chunk, left, [right]);
  };

  /**
   * What a drag does depends only on where on a line it starts, as in REAPER
   * and DaVinci Resolve: no tool has to be picked first.
   *
   *   the middle             move (Shift: ripple)        Alt: copy, Alt + Shift: slip
   *   either edge            trim, both ways: over the line's own cuts too (Shift: up to them)
   *                                                      Alt: stretch
   *   a cut between parts    its middle moves the cut, both parts follow; at an end of the line it is
   *                          gone. Its left and right side trim the part there, as an edge does
   *   a top corner           fade in / fade out
   *   the top edge between   gain (drag up or down)
   */
  type Zone = 'move' | 'copy' | 'slip' | 'trimLeft' | 'trimRight' | 'stretchLeft' | 'stretchRight' | 'rollLeft' | 'rollRight' | 'fadeIn' | 'fadeOut' | 'gain';

  /**
   * The part of the same line that meets `chunk` at a cut on its `side`: it
   * starts where `chunk` ends, on the timeline and in the line, at the same
   * speed, as a split leaves them. Moving that cut moves both edges, as
   * REAPER and DaVinci Resolve roll an edit.
   */
  const seamPartner = (chunk: Chunk, side: 'left' | 'right') =>
    chunks.find((c) => c.key === chunk.key && c.lane === chunk.lane && (side === 'right' ? meetAtCut(chunk.part, c.part) : meetAtCut(c.part, chunk.part))) ?? null;
  /** The cut within reach of `clientX`, if one is; with the Blade all of it moves the cut. */
  const cutZoneAt = (el: HTMLElement, chunk: Chunk, clientX: number): 'rollLeft' | 'rollRight' | null => {
    const box = el.getBoundingClientRect();
    const x = clientX - box.left;
    if (cutGrip(x, box.width) && seamPartner(chunk, 'left')) return 'rollLeft';
    return cutGrip(box.width - x, box.width) && seamPartner(chunk, 'right') ? 'rollRight' : null;
  };

  const zoneAt = (el: HTMLElement, chunk: Chunk, clientX: number, clientY: number, alt: boolean, shift = false): Zone => {
    if (farView.far && !chunk.file) return 'move';
    const box = el.getBoundingClientRect();
    const x = clientX - box.left;
    const y = clientY - box.top;
    const length = partLength(chunk.part);
    const pxPerSecond = box.width / Math.max(1e-6, length);
    // A narrow line keeps room in the middle to be moved.
    const edge = Math.min(EDGE_PX, box.width / 4);
    if (y <= FADE_BAND_PX && box.width >= 24) {
      const fadeInX = chunk.part.fadeIn * pxPerSecond;
      const fadeOutX = box.width - chunk.part.fadeOut * pxPerSecond;
      if (Math.abs(x - fadeInX) <= CORNER_PX && x < box.width / 2) return 'fadeIn';
      if (Math.abs(x - fadeOutX) <= CORNER_PX && x >= box.width / 2) return 'fadeOut';
    }
    if (compactVideo) {
      // Video edit: on the level line (within 4 px), as DaVinci's; the name strip at the foot moves the clip.
      const lineY = 3 + volumeY(chunk.part.gainDb, box.height - bandOf(box.height) - 6);
      if (y < box.height - bandOf(box.height) && Math.abs(y - lineY) <= 4 && box.width >= 24 && x > edge && x < box.width - edge && !chunk.part.vol?.length) return 'gain';
    } else if (y <= TOP_BAND_PX && box.width >= 24 && x > edge && x < box.width - edge) return 'gain';
    const cut = alt ? null : cutZoneAt(el, chunk, clientX);
    if (cut) {
      if (!shift && cutGrip(cut === 'rollLeft' ? x : box.width - x, box.width) === 'cut') return cut;
      return cut === 'rollLeft' ? 'trimLeft' : 'trimRight';
    }
    if (x <= edge) return alt ? 'stretchLeft' : 'trimLeft';
    if (x >= box.width - edge) return alt ? 'stretchRight' : 'trimRight';
    // Alt copies, as DaVinci Resolve and Premiere duplicate a clip; Alt + Shift slips.
    return alt ? (shift ? 'slip' : 'copy') : 'move';
  };

  const ZONE_CURSOR: Record<Zone, string> = {
    move: 'default',
    copy: 'copy',
    slip: 'ew-resize',
    trimLeft: TRIM_START_CURSOR,
    trimRight: TRIM_END_CURSOR,
    stretchLeft: 'col-resize',
    stretchRight: 'col-resize',
    rollLeft: ROLL_CURSOR,
    rollRight: ROLL_CURSOR,
    fadeIn: FADE_CURSOR,
    fadeOut: FADE_CURSOR,
    gain: 'ns-resize',
  };
  /** A hint under the timeline: what a drag or click does, then the keys that change it. */
  type Hint = { text: string; keys?: [string, string][] };
  const ZONE_HINT: Record<Zone, Hint> = {
    move: snap
      ? { text: 'Drag to move: it stops at the next line', keys: [['N', 'Snap off to go over it'], ['Shift', 'push the rest'], ['Alt', 'copy'], ['Esc', 'put back']] }
      : { text: 'Drag anywhere, over other lines too', keys: [['Shift', 'push the rest'], ['Alt', 'copy'], ['Esc', 'put back']] },
    copy: { text: 'Drag to copy: the line stays, a copy goes where you drop it', keys: [['Alt + Shift', 'slip instead'], ['Esc', 'put back']] },
    slip: { text: 'Drag to slip the audio inside' },
    trimLeft: { text: 'Drag to trim the start', keys: [['Shift', 'this part alone'], ['Alt', 'stretch']] },
    trimRight: { text: 'Drag to trim the end', keys: [['Shift', 'this part alone'], ['Alt', 'stretch']] },
    stretchLeft: { text: 'Drag to stretch, pitch kept' },
    stretchRight: { text: 'Drag to stretch, pitch kept' },
    rollLeft: { text: 'Drag to move the cut: to the end of the line it is gone', keys: [['A little to the side', 'trim that part'], ['Alt', 'stretch']] },
    rollRight: { text: 'Drag to move the cut: to the end of the line it is gone', keys: [['A little to the side', 'trim that part'], ['Alt', 'stretch']] },
    fadeIn: { text: 'Drag to fade in', keys: [['Shift', 'both ends together'], ['Double-click', 'no fade']] },
    fadeOut: { text: 'Drag to fade out', keys: [['Shift', 'both ends together'], ['Double-click', 'no fade']] },
    gain: { text: 'Drag up or down for gain' },
  };
  type Drag = {
    zone: Zone;
    chunk: Chunk;
    among: Chunk[];
    base: SyncEdits;
    t0: number;
    y0: number;
    rippled: boolean;
    /** The parts a move, gain or fade drag takes along: the dragged one alone unless it is one of several picked. */
    group: Chunk[];
    moved: boolean;
    label: string;
    /** The edits as this drag has them now. */
    next: SyncEdits | null;
    /** A roll: the parts either side of the cut, and the pauses (seconds into the line) the cut snaps to. */
    seam?: { left: Chunk; right: Chunk; pauses: { from: number; to: number }[] };
    /** The parts whose edges the drag holds now: a cut's two sides, or the part a trim went on into. */
    held?: { left: string | null; right: string | null };
    /** Shift on an edge: only this part is trimmed, up to the parts beside it. */
    alone?: boolean;
    /** Pressed with the Blade: the edits with the cut made there, for a press let go without a drag. */
    cut?: { edits: SyncEdits | null; x: number };
    /** A fade dragged with Shift: both ends of the part take the same fade. */
    both?: boolean;
    /** Video edit's level line: the clip's wave area on screen, so the line stays under the pointer. */
    gainBox?: { top: number; height: number };
  };

  /**
   * Alt + drag: a copy of each part the drag takes along, laid over it with an
   * id of its own, and the edits with the copies in. The copies are what then
   * moves; the parts they came from stay where they are. A copy plays the same
   * stretch of the same line, so its waveform, gain, fades and speed come with
   * it, and it is marked `copy` so the line is still measured where it was.
   */
  const withCopies = (base: SyncEdits, list: Chunk[]) => {
    let next = base;
    const copies = list.map((c) => {
      const part: SyncEditPart = { ...c.part, id: newPartId(c.key), copy: true };
      next = withParts(next, c.key, [...partsOf(next, lineOf(c), rate), part]);
      return { ...c, part };
    });
    return { edits: next, copies };
  };
  const drag = useRef<Drag | null>(null);
  /** A drag across empty lane: the parts it touches are picked. `keep` is what was picked before, with Ctrl. */
  const marquee = useRef<{ t0: number; lane0: number; keep: string[]; moved: boolean } | null>(null);
  /** The marquee: the time it spans and, with several speakers, the lanes it crosses. */
  const [band, setBand] = useState<{ from: number; to: number; laneFrom: number; laneTo: number } | null>(null);
  /** Video edit: a box dragged over empty video, text and look lanes, in px of the whole timeline's box (it can cross the subtitles' divider). */
  const videoBox = useRef<{ x0: number; y0: number; t0: number; additive: boolean; moved: boolean } | null>(null);
  const videoMarquee = onVideoMarquee ?? videoBridge?.onMarquee;
  const [videoBand, setVideoBand] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const startVideoBox = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!videoMarquee || e.button !== 0 || blade) return;
    // Its start is kept as a time, so it stays put while the timeline scrolls at an edge.
    videoBox.current = { x0: e.clientX, y0: e.clientY, t0: timeAt(e.clientX), additive: e.ctrlKey || e.metaKey, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const moveVideoBox = (e: React.PointerEvent<HTMLDivElement>) => {
    const b = videoBox.current;
    const box = zoom.lanesRef.current?.getBoundingClientRect();
    const whole = splitBoxRef.current;
    if (!b || !box || !whole) return;
    const at = whole.getBoundingClientRect();
    if (!b.moved && Math.abs(e.clientX - b.x0) < 4 && Math.abs(e.clientY - b.y0) < 4) return;
    b.moved = true;
    const x0 = box.left + ((b.t0 - zoom.viewStart()) / windowSeconds) * box.width;
    setVideoBand({ left: Math.min(x0, e.clientX) - at.left - whole.clientLeft, top: Math.min(b.y0, e.clientY) - at.top - whole.clientTop, width: Math.abs(e.clientX - x0), height: Math.abs(e.clientY - b.y0) });
  };
  const endVideoBox = (e: React.PointerEvent<HTMLDivElement>) => {
    const b = videoBox.current;
    videoBox.current = null;
    setVideoBand(null);
    if (!b || !videoMarquee) return;
    if (!b.moved) {
      if (!b.additive) videoMarquee([], false);
      return;
    }
    const from = Math.min(b.t0, timeAt(e.clientX));
    const to = Math.max(b.t0, timeAt(e.clientX));
    const top = Math.min(b.y0, e.clientY);
    const bottom = Math.max(b.y0, e.clientY);
    const hits: string[] = [];
    for (const lane of visibleExtraLanes ?? []) {
      if (!lane.pick) continue;
      const row = splitBoxRef.current?.querySelector(`[data-lane-key="${CSS.escape(lane.key)}"]`);
      const r = row?.getBoundingClientRect();
      if (!r || r.bottom < top || r.top > bottom) continue;
      for (const bar of lane.bars ?? []) if (bar.id && bar.start < to && bar.end > from) hits.push(`${lane.pick}:${bar.id}`);
    }
    videoMarquee(hits, b.additive);
  };

  /*
   * The edits a drag has, sent on to the live dub while it lasts, at most
   * every 60 ms: often enough to hear the line where it is, not so often
   * that every pixel starts it again.
   */
  const onDraftRef = useRef(onDraft);
  onDraftRef.current = onDraft;
  const onDragEditsRef = useRef(onDragEdits);
  onDragEditsRef.current = onDragEdits;
  const draftTimer = useRef<number | null>(null);
  const pendingDraft = useRef<SyncEdits | null>(null);
  const flushDraft = () => {
    draftTimer.current = null;
    const next = pendingDraft.current;
    pendingDraft.current = null;
    if (!next) return;
    onDraftRef.current?.(next);
    draftTimer.current = window.setTimeout(flushDraft, 60);
  };
  const sendDraft = (next: SyncEdits) => {
    pendingDraft.current = next;
    if (draftTimer.current === null) flushDraft();
  };
  const stopDraft = () => {
    if (draftTimer.current !== null) window.clearTimeout(draftTimer.current);
    draftTimer.current = null;
    pendingDraft.current = null;
  };
  useEffect(() => stopDraft, []);
  const [hud, setHud] = useState<{ x: number; text: string } | null>(null);
  const [snapLine, setSnapLine] = useState<number | null>(null);
  /** An edge or a cut being dragged: what it is told beside the pointer, and how far it can go on its lane. */
  const [trimSeen, setTrimSeen] = useState<{ told: TrimTold; reach: { from: number; to: number } | null; lane: number } | null>(null);
  /** While a fade is dragged: where it ends, as a guide down the lanes in the line's colour. */
  const [fadeGuide, setFadeGuide] = useState<{ at: number; color: string } | null>(null);
  /** The line under the pointer and what a drag there would do; `at` is the time under it, for S. */
  const [hover, setHover] = useState<{ id: string; zone: Zone } | null>(null);
  const pointerTime = useRef<{ id: string; at: number } | null>(null);

  const partUnder = (target: EventTarget | null) => {
    const el = (target as HTMLElement | null)?.closest?.('[data-part]') as HTMLElement | null;
    const chunk = el ? chunkOf(el.dataset.part || null) : null;
    return el && chunk ? { el, chunk } : null;
  };

  /** The dub's lines and the clips on the tracks in sight: keys go from one to the next of these, and pick or cut no other. */
  const chunksInSight = () => (someHidden ? chunks.filter((c) => soundShown(laneNames[laneOfChunk(c)])) : chunks);
  const allLinesPicked = () => chunks.length > 0 && chunks.every((c) => selectedSet.has(c.part.id));
  /**
   * Everything dragged together (Video edit, Ctrl + A): no time on the
   * timeline changes, only how much black and silence comes before the
   * original's 0, so the dub stays in sync with the picture. Right adds
   * it, left takes it away; with none left, left goes on to cut off the
   * start of the video (V1's trim), and right gives that back first.
   * It lands on whole frames.
   */
  /** While the whole timeline is dragged by its lead-in: it moves under the pointer, so its edges don't scroll. */
  const leadDragging = useRef(false);
  /** `onClick`: the press ended where it began, so it was a click on the thing under it. */
  const startLeadDrag = (clientX: number, onClick?: () => void) => {
    if (!onLeadInChange) return;
    const cut = videoBridge?.cutStart;
    const width = zoom.lanesRef.current?.getBoundingClientRect().width || 1;
    const perPx = zoom.windowSeconds / width;
    const lead0 = leadIn;
    const cut0 = cut?.at() ?? 0;
    const most = cut ? Math.max(cut0, cut.most()) : 0;
    let lead = lead0;
    let cutAt = cut0;
    let moved = false;
    const rate = timecodeFps();
    const frame = (s: number) => Math.round(s * rate) / rate;
    leadDragging.current = true;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - clientX) < 3) return;
      moved = true;
      // One line from the cut (below 0) through none to the lead-in (above 0).
      const at = frame(lead0 - cut0 + (ev.clientX - clientX) * perPx);
      lead = Math.max(0, at);
      cutAt = Math.min(most, Math.max(0, -at));
      setLeadDraft(lead);
      if (cut) cut.preview(cutAt);
    };
    const end = (keep: boolean) => {
      leadDragging.current = false;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      const changed = Math.abs(lead - lead0) > 1e-6 || Math.abs(cutAt - cut0) > 1e-6;
      if (keep && moved && changed) {
        if (cut) cut.commit(lead, cutAt);
        else onLeadInChange(lead);
        say(
          lead > 0
            ? `Everything starts ${Math.round(lead * 100) / 100} s in: black and silence before it.`
            : cutAt > 0
              ? `The first ${Math.round(cutAt * 100) / 100} s of the video are cut off: left out of the MP4.`
              : 'Everything starts at the beginning again.'
        );
      }
      setLeadDraft(null);
      cut?.preview(null);
      if (keep && !moved) onClick?.();
    };
    const up = () => end(true);
    const cancel = () => end(false);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  };

  /** A cut as a drag holds it, with the pauses it snaps to: all along the parts it can go over. */
  const seamOf = (left: Chunk, right: Chunk): NonNullable<Drag['seam']> => {
    const run = cutRun([left.part, right.part, ...chunks.filter((c) => c.key === left.key && c.part.id !== left.part.id && c.part.id !== right.part.id).map((c) => c.part)], left.part);
    const audio = left.original ? null : lineSamples(left);
    return { left, right, pauses: audio ? quietSpans(audio.samples, audio.sr, run[0].from, run[run.length - 1].to) : [] };
  };

  const onLanePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    rootRef.current?.focus({ preventScroll: true });
    // A press on the dub lets go of a stretch picked on the original, as a click anywhere else does in Resolve.
    setPick(null);
    const t = timeAt(e.clientX);
    const under = partUnder(e.target);
    if (rangeTool) {
      alignmentRequest.current?.abort();
      setAligningRange(false);
      setRangeWords(null);
      setTakeRange(null);
      if (!under || under.chunk.original || under.chunk.part.muted) return say('Drag inside one audible dub line to select words.');
      const { chunk } = under;
      if (lockedParts.has(chunk.part.id)) return sayLocked(lockKeyOf(chunk.lane));
      if (takesUnavailableKeys.includes(chunk.key)) return say('This line changed. Sync again before selecting its words.');
      setSelected(chunk.part.id);
      const start = clamp(t, chunk.part.start, partEnd(chunk.part));
      rangeDrag.current = { chunk, start, end: start };
      setTakeRange({ from: start, to: start });
      capture(e);
      return;
    }
    const additive = e.ctrlKey || e.metaKey;
    // A clip on a locked track is as empty lane: a click seeks, a drag picks what is not locked.
    const held = under && lockedParts.has(under.chunk.part.id);
    if (held) sayLocked(lockKeyOf(under.chunk.lane));
    if (held && blade) return;
    if (!under || held) {
      // A click seeks; a drag picks the parts it crosses (see onLanePointerMove).
      marquee.current = { t0: t, lane0: laneAt(e.clientY), keep: additive ? selectedIds : [], moved: false };
      capture(e);
      return;
    }
    const { el, chunk } = under;
    if (additive && !blade) {
      // Ctrl + click adds the part, or drops it when it is already picked.
      const id = chunk.part.id;
      setSelectedIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
      return;
    }
    // Clicking one of several picked parts keeps them all, so they can be dragged together.
    const keepGroup = selectedSet.has(chunk.part.id) && selectedIds.length > 1;
    if (keepGroup) setSelectedIds((ids) => [...ids.filter((x) => x !== chunk.part.id), chunk.part.id]);
    else setSelected(chunk.part.id);
    if (blade) {
      const at = videoBridge?.bladeT?.current ?? t;
      const next = splitAt(committed, chunk, at);
      const near = farView.far && !chunk.file ? null : cutZoneAt(el, chunk, e.clientX);
      if (!next && !near) return say('Too close to the edge of the line to cut there.');
      const partner = near && seamPartner(chunk, near === 'rollLeft' ? 'left' : 'right');
      // A drag moves the cut under the pointer, or the one this press makes; a click cuts.
      let base = committed;
      let seam: Drag['seam'];
      if (partner) seam = seamOf(...(near === 'rollLeft' ? ([partner, chunk] as const) : ([chunk, partner] as const)));
      else {
        const parts = partsOf(next, lineOf(chunk), rate);
        const left = parts.find((p) => p.id === chunk.part.id);
        const right = left && parts.find((p) => meetAtCut(left, p));
        if (!next || !left || !right || (farView.far && !chunk.file)) return next ? commit(next, `Split line ${chunk.label}`) : undefined;
        base = next;
        seam = seamOf({ ...chunk, part: left }, { ...chunk, part: right });
        setDraft(next);
      }
      drag.current = { seam, zone: near ?? 'rollRight', chunk, among: chunks, base, t0: t, y0: e.clientY, rippled: false, group: [chunk], moved: false, label: '', next: null, cut: { edits: next, x: e.clientX }, held: { left: seam.left.part.id, right: seam.right.part.id } };
      capture(e);
      return;
    }
    const zone = zoneAt(el, chunk, e.clientX, e.clientY, e.altKey, e.shiftKey);
    // From afar a line is a few pixels wide: a press picks it, and only several picked together are dragged.
    if (farView.far && !chunk.file && !keepGroup) return;
    // Everything picked in Video edit (Ctrl + A): the whole timeline moves, as in DaVinci Resolve, by the lead-in.
    if (zone === 'move' && keepGroup && allLinesPicked() && videoBridge?.wholePicked?.() && onLeadInChange) {
      startLeadDrag(e.clientX);
      return;
    }
    let seam: Drag['seam'];
    if (zone === 'rollLeft' || zone === 'rollRight') {
      const partner = seamPartner(chunk, zone === 'rollLeft' ? 'left' : 'right')!;
      seam = zone === 'rollLeft' ? seamOf(partner, chunk) : seamOf(chunk, partner);
    }
    const takes = keepGroup ? group : [chunk];
    const copied = zone === 'copy' ? withCopies(committed, takes) : null;
    const copyOfChunk = copied?.copies[takes.indexOf(chunk)];
    drag.current = {
      seam,
      zone,
      chunk: copyOfChunk ?? chunk,
      among: copied ? [...chunks, ...copied.copies] : chunks,
      base: copied?.edits ?? committed,
      t0: t,
      y0: e.clientY,
      // A copy goes where it is dropped: nothing else makes room for it.
      rippled: !copied && (ripple || e.shiftKey),
      group: copied?.copies ?? takes,
      moved: false,
      label: '',
      next: null,
      alone: (zone === 'trimLeft' || zone === 'trimRight') && e.shiftKey,
      ...(seam ? { held: { left: seam.left.part.id, right: seam.right.part.id } } : zone === 'trimLeft' ? { held: { left: null, right: chunk.part.id } } : zone === 'trimRight' && { held: { left: chunk.part.id, right: null } }),
      both: (zone === 'fadeIn' || zone === 'fadeOut') && e.shiftKey,
      ...(zone === 'gain' && compactVideo && (() => {
        const box = el.getBoundingClientRect();
        return { gainBox: { top: box.top + 3, height: Math.max(1, box.height - bandOf(box.height) - 6) } };
      })()),
    };
    if (drag.current.held) pickEdge({ owner: 'dub', ...drag.current.held });
    capture(e);
  };

  /*
   * The pointer moves more often than the screen draws: only its last move
   * before each frame is worked out, and a drop works out the one waiting.
   */
  type LaneMove = { clientX: number; clientY: number; altKey: boolean; shiftKey: boolean; target: EventTarget | null };
  const pendingMove = useRef<LaneMove | null>(null);
  const moveFrame = useRef<number | null>(null);
  const moveOnLaneRef = useRef<(e: LaneMove) => void>(() => {});
  const flushMove = () => {
    if (moveFrame.current !== null) cancelAnimationFrame(moveFrame.current);
    moveFrame.current = null;
    const move = pendingMove.current;
    pendingMove.current = null;
    if (move) moveOnLaneRef.current(move);
  };
  useEffect(() => () => void (moveFrame.current !== null && cancelAnimationFrame(moveFrame.current)), []);
  const onLanePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    pendingMove.current = { clientX: e.clientX, clientY: e.clientY, altKey: e.altKey, shiftKey: e.shiftKey, target: e.target };
    if (moveFrame.current === null) moveFrame.current = requestAnimationFrame(flushMove);
  };
  const moveOnLane = (e: LaneMove) => {
    const range = rangeDrag.current;
    if (range) {
      range.end = clamp(timeAt(e.clientX), range.chunk.part.start, partEnd(range.chunk.part));
      setTakeRange({ from: Math.min(range.start, range.end), to: Math.max(range.start, range.end) });
      return;
    }
    if (rangeTool) return;
    const m = marquee.current;
    if (m) {
      const t = timeAt(e.clientX);
      const width = laneRef.current?.getBoundingClientRect().width || 1;
      if (!m.moved && (Math.abs(t - m.t0) / windowSeconds) * width < 4) return;
      m.moved = true;
      const from = Math.min(m.t0, t);
      const to = Math.max(m.t0, t);
      const lane = laneAt(e.clientY);
      const laneFrom = Math.min(m.lane0, lane);
      const laneTo = Math.max(m.lane0, lane);
      setBand({ from, to, laneFrom, laneTo });
      const touched = chunks
        .filter((c) => c.part.start < to && partEnd(c.part) > from && laneOfChunk(c) >= laneFrom && laneOfChunk(c) <= laneTo && soundShown(laneNames[laneOfChunk(c)]))
        .map((c) => c.part.id);
      setSelectedIds([...m.keep.filter((id) => !touched.includes(id)), ...touched]);
      return;
    }
    const d = drag.current;
    if (!d) {
      // Not dragging: show what a drag here would do.
      const over = partUnder(e.target);
      const under = over && !lockedParts.has(over.chunk.part.id) ? over : null;
      if (under) pointerTime.current = { id: under.chunk.part.id, at: timeAt(e.clientX) };
      else pointerTime.current = null;
      const zone = !under ? null : blade ? (farView.far && !under.chunk.file) || e.shiftKey ? null : cutZoneAt(under.el, under.chunk, e.clientX) : zoneAt(under.el, under.chunk, e.clientX, e.clientY, e.altKey, e.shiftKey);
      const next = under && zone ? { id: under.chunk.part.id, zone } : null;
      if (next?.id !== hover?.id || next?.zone !== hover?.zone) setHover(next);
      return;
    }
    const t = timeAt(e.clientX);
    const dt = t - d.t0;
    const dy = e.clientY - d.y0;
    if (!d.moved && (d.cut ? Math.abs(e.clientX - d.cut.x) < BLADE_DRAG_PX : Math.abs(dt) < windowSeconds / 2000 && Math.abs(dy) < 2)) return;
    d.moved = true;
    const { chunk, base, zone } = d;
    const part = chunk.part;
    const line = lineOf(chunk);
    const laneBox = laneRef.current!.getBoundingClientRect();
    let next: SyncEdits = base;
    let text = '';
    let seen: typeof trimSeen = null;
    let snapped: { at: number; label: string } | null = null;

    const several = d.group.length > 1 ? ` · ${d.group.length} lines` : '';
    if (zone === 'fadeIn' || zone === 'fadeOut') {
      const length = partLength(part);
      const value = zone === 'fadeIn' ? t - part.start : partEnd(part) - t;
      const fade = Math.round(clamp(value, 0, length / 2) * 100) / 100;
      // Every picked part gets the same fade, as far as its own length allows; with Shift, at both ends.
      next = changeAll(base, d.group, (p) => {
        const f = Math.min(fade, partLength(p) / 2);
        return d.both ? { ...p, fadeIn: f, fadeOut: f } : { ...p, [zone]: f };
      });
      d.label = `${d.both ? 'Fade both ends of' : zone === 'fadeIn' ? 'Fade in' : 'Fade out'} ${groupName(d.group)}`;
      // The knob says the length; the note by the pointer only when several lines or both ends change.
      text = several || d.both ? `${d.both ? 'both ends' : zone === 'fadeIn' ? 'fade in' : 'fade out'} ${Math.round(fade * 1000)} ms${several}` : '';
      setFadeGuide({ at: zone === 'fadeIn' ? part.start + fade : partEnd(part) - fade, color: laneHue(chunk) });
    } else if (zone === 'gain') {
      const gainDb = d.gainBox
        ? clamp(Math.round(volumeDbAtY(e.clientY - d.gainBox.top, d.gainBox.height) * 2) / 2, MIN_GAIN_DB, MAX_GAIN_DB)
        : clamp(Math.round((part.gainDb - dy * DB_PER_PX) * 2) / 2, MIN_GAIN_DB, MAX_GAIN_DB);
      // The picked parts move by the same dB, so their levels keep their balance.
      const change = gainDb - part.gainDb;
      next = changeAll(base, d.group, (p) => ({ ...p, gainDb: clamp(p.gainDb + change, MIN_GAIN_DB, MAX_GAIN_DB) }));
      d.label = `Set the gain of ${groupName(d.group)}`;
      text = d.group.length > 1 ? `gain ${change > 0 ? '+' : ''}${change.toFixed(1)} dB${several}` : `gain ${gainDb > 0 ? '+' : ''}${gainDb.toFixed(1)} dB`;
    } else if (zone === 'move' || zone === 'copy') {
      const onset = line.lead > part.from && line.lead < part.to ? partTime(part, line.lead) - part.start : 0;
      const hit = snapNear(
        [
          { t: part.start + dt + onset, kinds: ['start', 'playhead'] },
          { t: part.start + dt, kinds: snapsOf(['edge', 'playhead'], Boolean(chunk.file)) },
          { t: partEnd(part) + dt, kinds: snapsOf(['edge', 'end'], Boolean(chunk.file)) },
        ],
        new Set(d.group.map((c) => c.part.id))
      );
      const delta = dt + (hit?.delta ?? 0);
      const result = shiftedMany(base, d.group, delta, d.rippled, d.among);
      next = result.edits;
      // Clips on tracks go up or down onto the track under the pointer; lines of the dub stay on their lane.
      const under = d.group.every((c) => c.file) ? trackOfLane(laneNames[laneAt(e.clientY)] ?? '') : null;
      const overTrack = trackLocked(under) ? null : under;
      if (overTrack && d.group.some((c) => trackOfLane(c.lane) !== overTrack)) next = toTrack(next, d.group, overTrack);
      if (hit && !result.blocked) snapped = hit;
      const unit = baseReport.units[chunk.unitIndex];
      const newPart = partsOf(next, line, rate).find((p) => p.id === part.id) ?? part;
      const onsetNow = line.lead > newPart.from && line.lead < newPart.to ? partTime(newPart, line.lead) : newPart.start;
      // Snap on: the line it stopped against, so a move that won't go further says why.
      const groupIds = new Set(d.group.map((c) => c.part.id));
      const against = result.blocked && snap && !d.rippled
        ? d.among.find((o) => !groupIds.has(o.part.id) && !o.part.muted && laneOfChunk(o) === laneOfChunk(chunk) &&
            (Math.abs(partEnd(o.part) - newPart.start) < 1e-6 || Math.abs(o.part.start - partEnd(newPart)) < 1e-6))
        : undefined;
      const toName = overTrack && d.group.some((c) => trackOfLane(c.lane) !== overTrack) ? trackById.get(overTrack)?.name : undefined;
      d.label = `${zone === 'copy' ? `Copy ${groupName(d.group)}` : `${d.rippled ? 'Ripple move' : 'Move'} ${groupName(d.group)}`}${toName ? ` to ${toName}` : ''}`;
      text = `${zone === 'copy' ? 'copy ' : ''}Δ ${formatShift(result.moved)}${several}${toName ? ` · to ${toName}` : ''}${unit ? ` · line ${chunk.label} vs original ${formatShift(onsetNow - unit.srcStart)}` : ''}${
        against ? ` · against ${against.original ? 'clip' : 'line'} ${against.label}` : snapped ? ` · snap: ${snapped.label}` : ''
      }`;
    } else if (zone === 'slip') {
      const span = part.to - part.from;
      const from = clamp(part.from - dt * part.rate, 0, lineSeconds(chunk) - span);
      next = replacePart(base, chunk, { ...part, from, to: from + span });
      d.label = `Slip line ${chunk.label}`;
      // Slipping needs audio hidden past a trimmed edge, as in REAPER.
      text = span >= lineSeconds(chunk) - 1e-6 ? 'nothing to slip: trim an edge first, then slip' : `slip ${formatShift(from - part.from)}`;
    } else if ((zone === 'rollLeft' || zone === 'rollRight') && d.seam) {
      // The cut moves and both parts follow it, so nothing is lost or heard twice; at an end of the line it is gone.
      const { left, right, pauses } = d.seam;
      const a = left.part;
      const parts = partsOf(base, lineOf(left), rate);
      const run = cutRun(parts, parts.find((p) => p.id === a.id) ?? a);
      const ends = [run[0].start, partEnd(run[run.length - 1])];
      const cut0 = partEnd(a);
      const inLine = (t: number) => a.from + (t - a.start) * a.rate;
      const onTimeline = (s: number) => a.start + (s - a.from) / a.rate;
      const cut = cut0 + dt;
      // The middle of the nearest pause first, within twice the snap reach: that is where a cut was meant to go. The line's own ends hold as far.
      const reach = ((2 * SNAP_PX) / laneBox.width) * windowSeconds;
      const near = snap
        ? [...ends.map((at) => ({ at, label: '' })), ...pauses.map((p) => ({ at: onTimeline((p.from + p.to) / 2), label: 'pause' }))]
            .filter((x) => Math.abs(x.at - cut) <= reach)
            .sort((x, y) => Math.abs(x.at - cut) - Math.abs(y.at - cut))[0]
        : undefined;
      if (near) snapped = near;
      else {
        const hit = snapNear([{ t: cut, kinds: snapsOf(ANY_SNAP, Boolean(chunk.file)) }], new Set([a.id, right.part.id]), cut0);
        if (hit) snapped = hit;
      }
      const wanted = snapped ? snapped.at : cut;
      const moved = moveCut(parts, a.id, wanted);
      if (!moved) return;
      if (Math.abs(moved.at - wanted) > 1e-6 || moved.gone) snapped = null;
      next = withParts(base, left.key, moved.parts);
      d.held = { left: moved.left, right: moved.right };
      const at = inLine(moved.at);
      const line = left.label.replace(/[a-z]+$/, '').trim() || left.label;
      d.label = moved.gone ? `Take the cut out of ${left.original ? 'clip' : 'line'} ${line}` : left.label === right.label ? `Split line ${left.label}` : `Move the cut between ${left.label} and ${right.label}`;
      const note = moved.gone ? 'no cut left here' : snapped ? snapped.label || 'line end' : pauses.some((p) => at > p.from && at < p.to) ? 'in a pause' : !chunk.original && bankBuffer ? 'through sound' : null;
      seen = { told: { x: e.clientX, y: e.clientY, side: 'cut', by: moved.at - cut0, note }, reach: { from: ends[0], to: ends[1] }, lane: laneOfChunk(left) };
    } else if (zone === 'trimLeft' || zone === 'trimRight') {
      // Out, the hidden sound comes back, over the line's own next part; in, past this part into the next. Never over another line.
      const side = zone === 'trimLeft' ? 'start' : 'end';
      const edge0 = side === 'start' ? part.start : partEnd(part);
      const parts = partsOf(base, line, rate);
      const beside = partsBeside(parts, part);
      const own = new Set(d.alone ? [] : [...beside.before, ...beside.after].map((p) => p.id));
      // Its own parts give way as it goes over them: their edges, moving with it, would hold it back.
      const hit = snapNear([{ t: edge0 + dt, kinds: snapsOf(ANY_SNAP, Boolean(chunk.file)) }], new Set([part.id, ...own]), edge0);
      const pulled = pullEdge(parts, part.id, side, edge0 + dt + (hit?.delta ?? 0), { ...roomOf(part.id, d.among, own), seconds: lineSeconds(chunk) }, d.alone);
      if (!pulled) return;
      next = withParts(base, chunk.key, pulled.parts);
      d.held = side === 'start' ? { left: null, right: pulled.id } : { left: pulled.id, right: null };
      if (hit) snapped = hit;
      d.label = `Trim the ${side} of line ${chunk.label}`;
      const taken = parts.length - pulled.parts.length;
      const held = pulled.parts.find((p) => p.id === pulled.id);
      const room = { ...roomOf(part.id, d.among, own), seconds: lineSeconds(chunk) };
      const far = pullEdge(parts, part.id, side, side === 'start' ? -1e6 : 1e6, room, d.alone)?.at ?? pulled.at;
      // Pulled further than it goes: its sound is all out, or another line is there.
      const over = side === 'start' ? pulled.at - (edge0 + dt) : edge0 + dt - pulled.at;
      const stuck = !hit && over > 1 / timecodeFps() && Math.abs(pulled.at - far) < 1e-3;
      const out = side === 'start' ? part.start - part.from / part.rate : part.start + (lineSeconds(chunk) - part.from) / part.rate;
      const note = stuck ? (Math.abs(pulled.at - out) < 1e-3 ? `its sound ${side === 'start' ? 'starts' : 'ends'} here` : `the ${side === 'start' ? 'line before' : 'next line'} is here`) : taken > 0 ? `${taken} part${taken > 1 ? 's' : ''} taken in` : (snapped?.label ?? null);
      seen = {
        told: { x: e.clientX, y: e.clientY, side, by: pulled.at - edge0, length: held ? partLength(held) : 0, note, stuck },
        reach: Math.abs(far - pulled.at) > 1e-3 ? { from: Math.min(far, pulled.at), to: Math.max(far, pulled.at) } : null,
        lane: laneOfChunk(chunk),
      };
    } else {
      // Stretch: the edge dragged moves, the other stays where it is.
      const span = part.to - part.from;
      const { lo, hi } = roomOf(part.id, d.among);
      const right = zone === 'stretchRight';
      const hit = snapNear([{ t: (right ? partEnd(part) : part.start) + dt, kinds: snapsOf(ANY_SNAP, Boolean(chunk.file)) }], part.id);
      const moved = (right ? partEnd(part) : part.start) + dt + (hit?.delta ?? 0);
      const length = right ? Math.min(hi, moved) - part.start : partEnd(part) - Math.max(lo, moved);
      const speed = Math.round(clamp(span / Math.max(MIN_PART_SECONDS, length), MIN_EDIT_RATE, MAX_EDIT_RATE) * 1000) / 1000;
      next = replacePart(base, chunk, { ...part, rate: speed, ...(right ? {} : { start: partEnd(part) - span / speed }) });
      if (hit) snapped = hit;
      d.label = `Stretch line ${chunk.label}`;
      text = `speed ${Math.round(speed * 100)}% · ${(span / speed).toFixed(2)} s · pitch kept`;
    }

    d.next = next;
    setDraft(next);
    onDragEditsRef.current?.(next);
    lastMove.current = e;
    if ((zone === 'move' || zone === 'copy') && edgeFrame.current === null) edgeFrame.current = requestAnimationFrame(() => edgeStepRef.current());
    // A stretch is heard once dropped: working out a new speed on every move would hold up the drag.
    if (zone !== 'stretchLeft' && zone !== 'stretchRight') sendDraft(next);
    setSnapLine(snapped ? snapped.at : null);
    setTrimSeen(seen);
    setHud(text && !seen ? { x: clamp(e.clientX - laneBox.left + 12, 0, Math.max(0, laneBox.width - 260)), text } : null);
  };

  moveOnLaneRef.current = moveOnLane;

  /*
   * A line moved up to either edge of the lane scrolls the timeline that way,
   * faster the closer it gets, and keeps going while it is held there: a line
   * can be carried anywhere on the dub in one drag, as in REAPER.
   */
  const lastMove = useRef<LaneMove | null>(null);
  const edgeFrame = useRef<number | null>(null);
  const edgeStepRef = useRef<() => void>(() => {});
  const stopEdgeScroll = () => {
    if (edgeFrame.current !== null) cancelAnimationFrame(edgeFrame.current);
    edgeFrame.current = null;
    setDragReach(0);
  };
  edgeStepRef.current = () => {
    const d = drag.current;
    const m = lastMove.current;
    const r = laneRef.current?.getBoundingClientRect();
    const reach = r ? Math.min(48, r.width / 6) : 0;
    const push = !r || !m ? 0 : m.clientX < r.left + reach ? (m.clientX - r.left - reach) / reach : m.clientX > r.right - reach ? (m.clientX - r.right + reach) / reach : 0;
    if (!d || (d.zone !== 'move' && d.zone !== 'copy') || !m || push === 0) {
      edgeFrame.current = null;
      return;
    }
    const step = clamp(push, -1.5, 1.5) * windowSeconds * 0.015;
    // Held at the right edge where the timeline can scroll no further (zoomed out, or at its end):
    // it grows to make room, as in DaVinci Resolve.
    const wanted = zoom.viewStart() + windowSeconds + step;
    if (step > 0 && wanted > zoom.scrollEnd - 1e-6) setDragReach((r) => Math.max(r, wanted));
    zoom.scrollTo(zoom.viewStart() + step);
    // Still marked running, so the move below doesn't start a second loop.
    moveOnLaneRef.current(m);
    edgeFrame.current = requestAnimationFrame(() => edgeStepRef.current());
  };
  useEffect(() => stopEdgeScroll, []);
  /** Every other drag along the timeline (playhead, trims, clips, captions, texts, selection boxes) scrolls at the edges the same way. */
  const edgeScrollDown = useEdgeAutoScroll({
    box: () => zoom.lanesRef.current?.getBoundingClientRect(),
    windowSeconds,
    scrollBy: (s) => zoom.scrollTo(zoom.viewStart() + s),
    skip: () => leadDragging.current || edgeFrame.current !== null || drag.current?.zone === 'move' || drag.current?.zone === 'copy',
  });

  /** Esc while dragging: the drag is dropped and the lines go back to where they were. */
  const cancelDrag = () => {
    const d = drag.current;
    if (!d) return false;
    drag.current = null;
    stopDraft();
    stopEdgeScroll();
    setHud(null);
    setTrimSeen(null);
    setSnapLine(null);
    setDraft(null);
    onDragEditsRef.current?.(null);
    if (d.moved) onDraftRef.current?.(null);
    say('Put back where it was.');
    return true;
  };

  const endDrag = () => {
    // Where the pointer was let go, not where the last frame drew it.
    flushMove();
    const range = rangeDrag.current;
    if (range) {
      rangeDrag.current = null;
      if (!bankBlob || !range.chunk.unit || Math.abs(range.start - range.end) < 0.01) {
        setTakeRange(null);
        say('Drag across the words to retake, or open Takes and click the words.');
        return;
      }
      const controller = new AbortController();
      alignmentRequest.current?.abort();
      alignmentRequest.current = controller;
      setAligningRange(true);
      void alignTakeWords(bank, bankBlob, lineOf(range.chunk), range.chunk.unit.text, { apiKey: elApiKey, signal: controller.signal })
        .then(words => {
          if (controller.signal.aborted) return;
          const picked = wordsInTakeRange(words, range.chunk.part, range.start, range.end);
          if (!picked) throw new Error('No complete words in this range. Widen it or pick words in Takes.');
          setTakeRange({ from: picked.start, to: picked.end });
          setRangeWords({ key: range.chunk.key, from: picked.from, to: picked.to, text: picked.text });
          onOpenTakes?.(range.chunk.key, { from: picked.from, to: picked.to }, false, copyIdOf(range.chunk));
        })
        .catch(err => {
          if (!controller.signal.aborted) { setTakeRange(null); say(err?.message || 'Could not match words. Open Takes to pick them manually.'); }
        })
        .finally(() => { if (!controller.signal.aborted) setAligningRange(false); });
      return;
    }
    const m = marquee.current;
    if (m) {
      marquee.current = null;
      setBand(null);
      if (!m.moved) {
        // A click on empty lane: the playhead goes there, and nothing stays picked unless Ctrl was held.
        if (m.keep.length === 0) {
          setSelectedIds([]);
          // Video edit: the clips, texts and captions picked go too, so a click off them always lets go.
          videoMarquee?.([], false);
        }
        zoom.setFollow(true);
        onSeek(clamp(m.t0, zoom.start, zoom.extent));
      }
      return;
    }
    const d = drag.current;
    drag.current = null;
    stopDraft();
    setHud(null);
    setTrimSeen(null);
    setSnapLine(null);
    stopEdgeScroll();
    if (d?.cut && !d.moved) {
      // The Blade, pressed and let go: a cut there.
      setDraft(null);
      if (d.cut.edits) commit(d.cut.edits, `Split line ${d.chunk.label}`);
      else say('Too close to the edge of the line to cut there.');
      return;
    }
    // A cut made and dragged in one go is told from the line as it was before it.
    const from = d?.cut ? committed : d?.base;
    // A drag that changed nothing (a slip with nothing to slip, a move against a wall) leaves no step.
    const changed =
      d?.next &&
      (bank.lines.some((line) => JSON.stringify(partsOf(d.next, line, rate)) !== JSON.stringify(partsOf(from, line, rate))) ||
        originalsOf(d.next) !== originalsOf(from));
    if (d?.moved && d.held) {
      // The edge stays picked where it was let go, on the part it is of now; a cut that is gone is picked no more.
      const gone = d.seam && !(d.held.left && d.held.right);
      pickEdge(gone ? null : { owner: 'dub', ...d.held });
      const holds = d.held.left ?? d.held.right;
      if (changed && holds && holds !== d.chunk.part.id && !(d.held.right === d.chunk.part.id)) setSelected(holds);
    }
    if (d?.moved && d.next && changed) commit(d.next, d.label || `Edit line ${d.chunk.label}`);
    // Committed edits reach the live dub with the job's; a drag that changed nothing puts it back.
    else if (d?.moved) onDraftRef.current?.(null);
    setDraft(null);
    onDragEditsRef.current?.(null);
  };

  // ---- Split at pauses (D) and Tighten silences (Q) ----
  // One panel, by hand, on the picked lines (every line when none is picked):
  // each part is split where its line goes quiet, in the middle of the pause
  // (D: the silence kept, every piece where it was, as REAPER's Dynamic split)
  // or with the silence taken out (Q), shown in red on the timeline as the
  // settings change and heard with Listen, before Apply. Then Close up: the
  // picked parts play back to back while the first part after them stays where
  // it is ('picked'), or every part does ('all', for audio with no picture to
  // keep in sync), or nothing moves ('off').

  const [tighten, setTighten] = useState<{
    settings: TightenSettings;
    /** The slider's level while it is on Auto: the first line's own. */
    manualDb: number;
    closeUp: 'off' | 'picked' | 'all';
    checkWords: boolean;
    /** The parts picked when it opened; none: Picked lines only has nothing to work on. */
    picked: string[];
    listening: boolean;
  } | null>(null);
  /** Each line's words as forced alignment hears them, for this bank: by line key, and a copy with samples of its own by those. */
  const [tightenWords, setTightenWords] = useState<Record<string, TakeWord[] | 'loading' | 'failed'>>({});
  const tightenRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    tightenRequest.current?.abort();
    setTightenWords({});
    setTighten(null);
  }, [bank]);
  useEffect(() => () => tightenRequest.current?.abort(), []);

  /** Where a part's words are kept in tightenWords: its line's, unless it is a copy with samples of its own. */
  const wordsKey = (chunk: Chunk) => (chunk.part.audio ? `${chunk.key}@${chunk.part.audio.bankStart}` : chunk.key);

  /**
   * Lines' samples read from a bank held as peaks, for the pauses panel (D
   * and Q): read when it needs them, let go when it closes, so finding pauses
   * in a long dub never holds all of it.
   */
  const [lineAudio, setLineAudio] = useState<Record<string, { samples: Float32Array; sr: number }>>({});
  const lineAudioKey = (chunk: Chunk) => {
    const line = lineOf(chunk);
    return `${line.bankStart}:${line.length}`;
  };
  useEffect(() => setLineAudio({}), [bankBuffer]);

  /** The line's samples, and their rate: from the decoded bank, or as read for the panel (null until they are); a clip on a track, its file's. */
  const lineSamples = (chunk: Chunk) => {
    if (chunk.file) {
      const buffer = audio?.buffers[chunk.file.id];
      return buffer ? { samples: oneWaveOf(buffer), sr: buffer.sampleRate } : null;
    }
    const decoded = decodedBuffer(bankBuffer);
    if (!decoded) return lineAudio[lineAudioKey(chunk)] ?? null;
    const sr = decoded.sampleRate;
    const line = lineOf(chunk);
    const from = Math.round((line.bankStart / rate) * sr);
    return { samples: decoded.getChannelData(0).subarray(from, from + Math.round((line.length / rate) * sr)), sr };
  };

  /** Reads the lines of `targets` not read yet from a bank held as peaks; resolves with what it read. */
  const readLines = async (targets: Chunk[]) => {
    const audio = bankBuffer;
    if (!isStreamedAudio(audio) || !audio.samples) return {};
    const sr = audio.samples.sampleRate;
    const missing = new Map(targets.filter((c) => !c.original && !lineAudio[lineAudioKey(c)]).map((c) => [lineAudioKey(c), lineOf(c)]));
    const got: Record<string, { samples: Float32Array; sr: number }> = {};
    for (const [key, line] of missing) {
      const from = Math.round((line.bankStart / rate) * sr);
      const [samples] = await audio.samples.read(from, from + Math.round((line.length / rate) * sr));
      got[key] = { samples, sr };
    }
    if (Object.keys(got).length > 0) setLineAudio((all) => ({ ...all, ...got }));
    return got;
  };

  /** A part that is, or was tightened from, one of `ids`. */
  const amongParts = (ids: string[], id: string) => ids.some((picked) => id === picked || id.startsWith(`${picked}~`));
  const tightenAll = tighten ? tighten.closeUp === 'all' || tighten.picked.length === 0 : false;
  // Every line is the dub's; a clip on a track is worked on only when it is picked.
  const tightenTargets = tighten ? chunks.filter((c) => (tightenAll ? !c.original : tighten.picked.includes(c.part.id))) : [];
  /** Only clips on tracks: they have no words to check, and the dub is never touched. */
  const tightenOnTrack = tightenTargets.length > 0 && tightenTargets.every((c) => c.file);

  /** The edits with the picked parts tightened, what is cut from each, and in all. */
  const tightenPreview = useMemo(() => {
    if (!tighten || (!bankBuffer && !tightenOnTrack)) return null;
    let next: SyncEdits = committed;
    const cutsByPart = new Map<string, { from: number; to: number }[]>();
    let cuts = 0;
    let removed = 0;
    let waiting = 0;
    let failed = 0;
    for (const chunk of tightenTargets) {
      const words = chunk.file ? undefined : tightenWords[wordsKey(chunk)];
      if (tighten.checkWords && !chunk.file && words === 'failed') { failed++; continue; }
      if (tighten.checkWords && !chunk.file && !Array.isArray(words)) { waiting++; continue; }
      const audio = lineSamples(chunk);
      if (!audio) { waiting++; continue; }
      const protect = Array.isArray(words) ? words : [];
      const result = tightenPart(audio.samples, audio.sr, chunk.part, tighten.settings, protect, { inPlace: tighten.closeUp === 'off' });
      if (result.cuts.length === 0) continue;
      // Shown in violet: the cuts only More pauses found (Off reads every other one too).
      const plain =
        tighten.settings.more && tighten.settings.more !== 'off'
          ? tightenPart(audio.samples, audio.sr, chunk.part, { ...tighten.settings, more: 'off' }, protect, { inPlace: true }).cuts
          : null;
      cutsByPart.set(
        chunk.part.id,
        plain ? markExtraCuts(result.cuts, plain) : result.cuts
      );
      cuts += result.cuts.length;
      removed += result.removed;
      const line = lineOf(chunk);
      next = withParts(next, chunk.key, partsOf(next, line, rate).flatMap((p) => (p.id === chunk.part.id ? result.parts : [p])));
    }
    // Close up: the picked parts follow one another at the shortest pause kept.
    const closed = { moved: 0, shift: 0 };
    if (tighten.closeUp !== 'off') {
      const close = (among: SyncBankLine[], joins: (part: SyncEditPart, key: string) => boolean) => {
        const done = closeUpParts(among.map((line) => ({ key: line.key, parts: partsOf(next, line, rate) })), joins, tighten.settings.minPause);
        for (const [key, parts] of done.parts) next = withParts(next, key, parts);
        closed.moved += done.moved;
        closed.shift = Math.max(closed.shift, done.shift);
      };
      // Each track closes up on its own: what plays on another one is not in its way.
      const trackLanes = tightenAll ? [] : [...new Set(tightenTargets.filter((c) => c.file).map((c) => c.lane))];
      if (!tightenOnTrack) close(lines, (part, key) => !isOriginalClip(key) && (tightenAll || (!isAudioClip(key) && amongParts(tighten.picked, part.id))));
      for (const lane of trackLanes) close(lines.filter((line) => isAudioClip(line.key) && line.speaker === lane), (part) => amongParts(tighten.picked, part.id));
    }
    return { next, cutsByPart, cuts, removed: Math.max(removed, closed.shift), moved: closed.moved, waiting, failed };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tighten, bankBuffer, lineAudio, committed, tightenWords, chunks, lines, audio?.buffers]);

  // The lines the panel works on, read from the file while it is open; closed, they are let go.
  const tightenOpen = Boolean(tighten);
  const tightenTargetKeys = tightenTargets.map(lineAudioKey).join(',');
  useEffect(() => {
    if (!tightenOpen) {
      setLineAudio((all) => (Object.keys(all).length > 0 ? {} : all));
      return;
    }
    void readLines(tightenTargets).catch((err) => console.warn('Lines could not be read for their pauses:', err));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tightenOpen, tightenTargetKeys, bankBuffer]);

  // What is heard follows the settings while Listen is on.
  useEffect(() => {
    if (tighten?.listening && tightenPreview) onDraftRef.current?.(tightenPreview.next);
  }, [tighten?.listening, tightenPreview]);

  const askWords = (targets: Chunk[]) => {
    if (!bankBlob) return;
    const missing = [...new Map(targets.filter((c) => c.unit && tightenWords[wordsKey(c)] === undefined).map((c) => [wordsKey(c), c])).values()];
    if (missing.length === 0) return;
    tightenRequest.current?.abort();
    const controller = new AbortController();
    tightenRequest.current = controller;
    setTightenWords((w) => ({ ...w, ...Object.fromEntries(missing.map((c) => [wordsKey(c), 'loading' as const])) }));
    for (const chunk of missing) {
      const at = wordsKey(chunk);
      void alignTakeWords(bank, bankBlob, lineOf(chunk), chunk.unit!.text, { apiKey: elApiKey, signal: controller.signal })
        .then((words) => !controller.signal.aborted && setTightenWords((w) => ({ ...w, [at]: words })))
        .catch(() => !controller.signal.aborted && setTightenWords((w) => ({ ...w, [at]: 'failed' })));
    }
  };

  /** The panel as D opens it ('keep': split only) or as Q does ('remove': tighten and close up). */
  const openPauses = async (silence: TightenSettings['silence'], wholeDub = false) => {
    // The dub's lines and the clips on tracks. With only clips of the original picked, nothing: never the whole dub instead.
    const picked = wholeDub ? [] : group.filter((c) => !c.original || c.file);
    const targets = picked.length > 0 ? picked : wholeDub || group.length === 0 ? chunks.filter((c) => !c.original) : [];
    if (targets.length === 0) return say(`Pick a dub line or a clip on a track to ${silence === 'keep' ? 'split' : 'tighten'}: clips of the original are left as they are.`);
    const onTrack = targets.every((c) => c.file);
    if (!onTrack && !bankBuffer) return say('The lines are still loading.');
    if (!onTrack && dubLocked) return sayLocked(DUB_LOCK);
    if (targets.some((c) => c.file && !audio?.buffers[c.file.id])) return say('The clip’s file is still loading.');
    const settings: TightenSettings = onTrack ? { ...TRACK_SPLIT, silence } : { ...(silence === 'keep' ? DEFAULT_SPLIT : DEFAULT_TIGHTEN), ...readMorePauses() };
    let first = lineSamples(targets[0]);
    if (!first) {
      try {
        first = (await readLines([targets[0]]))[lineAudioKey(targets[0])] ?? null;
      } catch {
        first = null;
      }
    }
    const manualDb = first ? Math.round(tightenLevelDb(first.samples, first.sr, settings)) : -50;
    // A clip on a track was put where it is on purpose: its pieces stay there until Close up is picked.
    const closeUp = silence === 'keep' || onTrack ? 'off' : picked.length > 0 ? 'picked' : 'all';
    setTighten({ settings, manualDb, closeUp, checkWords: true, picked: picked.map((c) => c.part.id), listening: false });
    askWords(targets);
  };
  const openSplit = () => void openPauses('keep');
  const openTighten = () => void openPauses('remove');

  /** More pauses and its breath switch, kept for the next time the panel opens. */
  const setMorePauses = (patch: Pick<TightenSettings, 'more'> | Pick<TightenSettings, 'breaths'>) => {
    if (!tighten) return;
    const settings = { ...tighten.settings, ...patch };
    setTighten({ ...tighten, settings });
    rememberMorePauses({ more: settings.more ?? 'off', breaths: settings.breaths !== false });
  };

  const closeUpTighten = (closeUp: 'off' | 'picked' | 'all') => {
    if (!tighten) return;
    // Closing up moves the pieces, so the silence between them goes too.
    const settings = closeUp === 'off' ? tighten.settings : { ...tighten.settings, silence: 'remove' as const };
    setTighten({ ...tighten, settings, closeUp });
    if (closeUp === 'all' && tighten.checkWords) askWords(chunks.filter((c) => !c.original));
  };

  const silenceTighten = (silence: TightenSettings['silence']) => {
    if (!tighten) return;
    const closeUp = silence === 'keep' || tightenOnTrack ? 'off' : tighten.closeUp !== 'off' ? tighten.closeUp : tighten.picked.length > 0 ? 'picked' : 'all';
    setTighten({ ...tighten, settings: { ...tighten.settings, silence }, closeUp });
  };

  const closeTighten = () => {
    if (tighten?.listening) onDraftRef.current?.(null);
    setTighten(null);
  };

  const applyTighten = () => {
    if (!tighten || !tightenPreview) return;
    const splitOnly = tighten.settings.silence === 'keep';
    if (tightenPreview.cuts === 0 && tightenPreview.moved === 0) {
      closeTighten();
      return say(splitOnly ? 'Nothing to split: no pause is that long or that quiet.' : 'Nothing to tighten: no pause is that long or that quiet, and the parts already sit close.');
    }
    const keys = [...new Set(tightenTargets.map((c) => c.unitIndex + 1))];
    const which = tightenOnTrack
      ? tightenTargets.length === 1 ? `clip ${tightenTargets[0].label}` : `${tightenTargets.length} clips`
      : tightenAll ? 'every line' : keys.length === 1 ? `line ${keys[0]}` : `${keys.length} lines`;
    const label = splitOnly ? `Split ${which} at pauses` : tighten.closeUp === 'off' ? `Take the silences out of ${which}` : `Tighten and close up ${which}`;
    commit(tightenPreview.next, label);
    say(`${tightenSummary(tightenPreview)} · Ctrl + Z undoes it`);
    setTighten(null);
  };

  /** What Apply does, in a few words. */
  const tightenSummary = ({ cuts, moved, removed }: { cuts: number; moved: number; removed: number }) =>
    [cuts > 0 && `${cuts} cut${cuts === 1 ? '' : 's'}`, moved > 0 && `${moved} part${moved === 1 ? '' : 's'} moved up`, removed >= 0.005 ? `−${removed.toFixed(2)} s` : 'nothing moves'].filter(Boolean).join(' · ');

  const listenTighten = () => {
    if (!tighten || !tightenPreview) return;
    setTighten({ ...tighten, listening: true });
    onDraftRef.current?.(tightenPreview.next);
    const start = Math.min(...tightenTargets.map((c) => c.part.start));
    onPlayFrom(Math.max(0, start - 0.3));
  };

  // ---- Actions ----

  /** `base`, with `gone` taken off it already, closed up: what came after them on the same track moves up (rippleShifts). `skip`: clips that are gone too, giving their line back. */
  const closedUp = (base: SyncEdits, gone: Chunk[], skip: string[]) => {
    const shifts = rippleShifts(
      chunks.filter((c) => !skip.includes(c.key)).map((c) => ({ id: c.part.id, start: c.part.start, end: partEnd(c.part), scope: rippleScope(c), muted: c.part.muted })),
      new Set(gone.map((c) => c.part.id))
    );
    let edits = base;
    for (const c of chunks) {
      const by = shifts.get(c.part.id);
      if (by) edits = replacePart(edits, c, { ...c.part, start: Math.max(0, c.part.start - by) });
    }
    return { edits, count: shifts.size, most: Math.max(0, ...shifts.values()) };
  };

  const act = {
    split: () => {
      // At the pointer when it is over a line, as REAPER splits; otherwise at the playhead.
      const pointed = pointerTime.current ? chunkOf(pointerTime.current.id) : null;
      const at = pointed && pointerTime.current ? pointerTime.current.at : currentTime;
      const target =
        pointed ??
        (current && currentTime > current.part.start && currentTime < partEnd(current.part) ? current : null) ??
        chunksInSight().find((c) => !c.part.muted && !lockedParts.has(c.part.id) && currentTime > c.part.start && currentTime < partEnd(c.part));
      if (!target) return say('Point at a line, or put the playhead inside one, to split it there.');
      const next = splitAt(committed, target, at);
      if (!next) return say('Too close to the edge of the line to cut there.');
      commit(next, `Split line ${target.label}`);
    },
    join: () => {
      if (!current) return say('Pick a part of a split line first.');
      // Only parts playing the same samples join: a copy retaken on its own is another take.
      const later = chunks
        .filter((c) => c.key === current.key && c.part.start > current.part.start && c.part.audio?.bankStart === current.part.audio?.bankStart)
        .sort((a, b) => a.part.start - b.part.start)[0];
      if (!later) return say('This line has no later part to join it to.');
      const joined: SyncEditPart = { ...current.part, to: Math.max(current.part.to, later.part.to), fadeOut: later.part.fadeOut };
      const end = joined.start + partLength(joined);
      const others = chunks.filter((c) => c.part.id !== current.part.id && c.part.id !== later.part.id && !c.part.muted && laneOfChunk(c) === laneOfChunk(current));
      if (others.some((c) => c.part.start < end - 1e-6 && partEnd(c.part) > joined.start + 1e-6 && c.part.start >= current.part.start)) {
        return say('No room to join: the joined line would run into the next one.');
      }
      const parts = partsOf(committed, lineOf(current), rate).filter((p) => p.id !== later.part.id).map((p) => (p.id === current.part.id ? joined : p));
      commit(withParts(committed, current.key, parts), `Join line ${current.label}`);
    },
    align: () => {
      if (!current) return say('Pick a line to align.');
      if (current.original) return say(current.file ? 'A clip on a track has no line of the script to align to.' : 'A clip of the original has no line of the script to align to.');
      const unit = baseReport.units[current.unitIndex];
      const line = lineOf(current);
      const parts = partsOf(committed, line, rate);
      const span = unit ? measuredSpan(current.key) : null;
      if (!unit || !span) return say('This line has no words left to align.');
      const delta = unit.srcStart - span;
      // The whole line moves, so its parts keep their places relative to each other.
      const ids = new Set(parts.map((p) => p.id));
      const first = chunks.filter((c) => ids.has(c.part.id)).sort((a, b) => a.part.start - b.part.start)[0];
      // As a move: it may land over a neighbour, drawn red; with Ripple the lines after it go too.
      let next = withParts(committed, current.key, parts.map((p) => ({ ...p, start: Math.max(0, p.start + delta) })));
      if (ripple && delta > 0) {
        for (const c of chunks) {
          if (ids.has(c.part.id) || lockedParts.has(c.part.id) || c.part.start <= first.part.start) continue;
          next = withParts(next, c.key, partsOf(next, lineOf(c), rate).map((p) => (p.id === c.part.id ? { ...p, start: p.start + delta } : p)));
        }
      }
      commit(next, `Align line ${current.label} to the original`);
    },
    mute: () => {
      if (group.length === 0) return say('Pick a line to mute.');
      // Any picked part still playing: mute them all. All muted: unmute them all.
      const muted = group.some((c) => !c.part.muted);
      commit(
        changeAll(committed, group, (p) => ({ ...p, muted })),
        `${muted ? 'Mute' : 'Unmute'} ${groupName(group)}`
      );
    },
    lock: () => {
      if (group.length === 0) return say('Pick a line to lock or unlock.');
      const keys = [...new Set(group.filter((c) => !c.original).map((c) => c.key))];
      if (keys.length === 0) return say('A clip always stays where you put it: Sync never moves it.');
      const locked = keys.some((key) => !(committed[key]?.locked ?? false));
      const next = { ...committed };
      for (const c of group) if (!c.original) next[c.key] = { parts: committed[c.key]?.parts ?? syncedParts(lineOf(c), rate), locked };
      const one = keys.length === 1;
      commit(next, `${locked ? 'Lock' : 'Unlock'} ${one ? `line ${group[0].label}` : `${keys.length} lines`}`);
      say(
        locked
          ? `Locked: Sync again leaves ${one ? 'this line where it is' : 'these lines where they are'}.`
          : `Unlocked: Sync again places ${one ? 'this line itself, and its' : 'these lines itself, and their'} edits go.`
      );
    },
    remove: (ripple = false) => {
      if (group.length === 0) return pick ? say("The original's sound stays whole here: M on its track mutes it.") : undefined;
      // A clip standing in for a line, taken off whole, gives the line its dub back rather than leaving it silent.
      const picked = new Set(group.map((c) => c.part.id));
      const stands = [...new Set(group.filter((c) => c.standsFor !== undefined).map((c) => c.key))].filter((key) =>
        chunks.every((c) => c.key !== key || picked.has(c.part.id))
      );
      const rest = group.filter((c) => !stands.includes(c.key));
      let next = backToDub(changeAll(committed, rest, () => null), stands).next;
      if (ripple && rest.length > 0) {
        const rippled = closedUp(next, rest, stands);
        next = rippled.edits;
        commit(next, `Ripple delete ${groupName(rest)}`);
        setSelected(null);
        return say(
          rippled.count === 0
            ? 'Removed. Nothing after it had to move. Undo brings it back.'
            : `Removed, and ${rippled.count === 1 ? 'the one after it' : `the ${rippled.count} after it`} moved up${rippled.most > 0 ? ` ${rippled.most.toFixed(2)} s` : ''}. Undo brings everything back.`
        );
      }
      commit(next, rest.length === 0 ? `Use the dub for ${stands.length === 1 ? `line ${lineNumber(committed[stands[0]].standsFor!.line)}` : `${stands.length} lines`}` : `Remove ${groupName(group)}`);
      setSelected(null);
      say(rest.length === 0 ? 'The dub plays there again. Undo brings the original back.' : 'Removed. Undo brings it back.');
    },
    reset: () => {
      const keys = [...new Set(group.map((c) => c.key))].filter((key) => committed[key]);
      if (keys.length === 0) return say(group.length > 1 ? 'These lines are as Sync placed them.' : 'This line is as Sync placed it.');
      const stands = keys.filter((key) => committed[key]?.standsFor);
      const rest = backToDub(committed, stands).next;
      for (const key of keys) delete rest[key];
      const first = group.find((c) => c.key === keys[0]);
      // Resetting a clip of the original takes it off the dub, as there is nothing Sync placed to go back to; one standing in for a line gives the line back.
      commit(rest, `Reset ${keys.length === 1 && first ? groupName([first]) : `${keys.length} lines`}`);
    },
    selectAll: () => {
      // Only what is in sight: Delete after it must not take what nobody sees.
      const seen = chunksInSight();
      setPickedHeads([]);
      const free = seen.filter((c) => !lockedParts.has(c.part.id)).length;
      setSelectedIds(seen.map((c) => c.part.id));
      if (seen.length === 0) return;
      say(free > 0 ? `${free} lines picked. Drag one to move them all; gain, fades and mute go to all of them.` : 'Every sound track is locked: nothing on them is picked.');
    },
    resetAll: () => {
      if (!hasEdits(committed)) return;
      // The clips on tracks are not edits of the dub: they stay.
      const kept = audioClipsOf(committed);
      const lines = Object.keys(committed).filter((key) => !isClip(key)).length;
      if (lines === 0) return say('The dub is as Sync placed it. Only clips on your tracks are left; delete a track to take its clips off.');
      commit(kept, 'Reset all edits');
      setSelected(null);
      // No confirm box: Reset all is one step in the project's saved history, so Undo brings every edit back.
      const reset = `${lines === 1 ? '1 line' : `${lines} lines`} back to where Sync placed them. Undo (Ctrl + Z) brings your edits back.`;
      say(hasEdits(kept) ? `${reset} The clips on your tracks stay.` : reset);
    },
    nudge: (seconds: number) => {
      if (group.length === 0) return;
      const result = shiftedMany(committed, group, seconds, ripple, chunks);
      if (Math.abs(result.moved) < 1e-6) {
        if (ripple) return say(`No room to move ${group.length > 1 ? 'them' : 'it'} further that way.`);
        return say(seconds < 0 && group.some((c) => c.part.start < 1e-6) ? 'Already at 0:00.' : 'Up against the next line. Turn Snap off (N) to go over it.');
      }
      commit(result.edits, `Nudge ${groupName(group)} ${formatShift(result.moved)}`);
    },
    undo: () => (projectHistory ? projectHistory.goTo(projectHistory.at - 1) : goTo(history.at - 1)),
    redo: () => (projectHistory ? projectHistory.goTo(projectHistory.at + 1) : goTo(history.at + 1)),
  };

  /** Where line `key`'s first word lands now. */
  function measuredSpan(key: string) {
    return unitByKey.get(key)?.placedStart ?? null;
  }

  const setField = (patch: Partial<SyncEditPart>, label: string) => {
    if (!current) return;
    let part = { ...current.part, ...patch };
    const { hi } = roomOf(current.part.id);
    // A start typed in goes where it says, as a move does, over a neighbour if need be.
    if (patch.start !== undefined) part.start = Math.max(0, patch.start);
    if (patch.rate !== undefined) {
      part.rate = clamp(patch.rate, MIN_EDIT_RATE, MAX_EDIT_RATE);
      if (part.start + partLength(part) > hi + 1e-6) return say('No room at that speed: the next line starts first.');
    }
    if (patch.fadeIn !== undefined || patch.fadeOut !== undefined) {
      const half = partLength(part) / 2;
      part = { ...part, fadeIn: clamp(part.fadeIn, 0, half), fadeOut: clamp(part.fadeOut, 0, half) };
    }
    commit(replacePart(committed, current, part), `${label} line ${current.label}`);
  };

  /**
   * Ctrl + T on a picked audio clip (pack 6): a crossfade with the clip it
   * touches on its track (the one before it, else the one after). The cut
   * opens to an overlap of up to a second, centred on it, taken from what
   * each file has past the cut, and the two fade across it. Nothing is
   * heard differently anywhere else.
   */
  const crossfadeAudio = (): boolean => {
    if (!current?.file) return false;
    const trackOf = (c: Chunk) => committed[c.key]?.audio?.track;
    const mine = trackOf(current);
    const near = (a: number, b: number) => Math.abs(a - b) < 0.02;
    const others = chunks.filter((c) => c.file && c !== current && trackOf(c) === mine && !c.part.muted);
    const before = others.find((c) => near(partEnd(c.part), current.part.start));
    const after = others.find((c) => near(c.part.start, partEnd(current.part)));
    const pair = before ? [before, current] : after ? [current, after] : null;
    if (!pair) {
      say('A crossfade needs another clip touching this one on its track.');
      return true;
    }
    const [a, b] = pair;
    const want = Math.min(1, partLength(a.part) / 2, partLength(b.part) / 2);
    // What each file has past the cut: the first can run on, the second can start earlier.
    const runOn = Math.min(want / 2, (lineSeconds(a) - a.part.to) / a.part.rate);
    const lead = Math.min(want / 2, b.part.from / b.part.rate);
    const overlap = Math.max(0, runOn + lead);
    if (overlap < 0.04) {
      say('No sound past the cut in either file: trim one back first to make room for a crossfade.');
      return true;
    }
    const cut = b.part.start;
    let next = replacePart(committed, a, { ...a.part, to: a.part.to + runOn * a.part.rate, fadeOut: overlap });
    next = replacePart(next, b, { ...b.part, start: Math.max(0, cut - lead), from: b.part.from - lead * b.part.rate, fadeIn: overlap });
    commit(next, `Crossfade ${a.file?.name ?? a.label} into ${b.file?.name ?? b.label} (${overlap.toFixed(2)} s)`);
    say(`Crossfade of ${overlap.toFixed(2)} s at the cut.`);
    return true;
  };

  /** Sets gain or fades on every picked part: the same value on each, fades held to half of each part. */
  const setGroupField = (patch: Partial<Pick<SyncEditPart, 'gainDb' | 'fadeIn' | 'fadeOut'>>, label: string) => {
    if (group.length === 0) return;
    commit(
      changeAll(committed, group, (p) => {
        const half = partLength(p) / 2;
        return {
          ...p,
          ...(patch.gainDb !== undefined && { gainDb: patch.gainDb }),
          ...(patch.fadeIn !== undefined && { fadeIn: clamp(patch.fadeIn, 0, half) }),
          ...(patch.fadeOut !== undefined && { fadeOut: clamp(patch.fadeOut, 0, half) }),
        };
      }),
      `${label} ${groupName(group)}`
    );
  };

  /**
   * One speed on every picked dub line, pitch kept. Each line keeps its start,
   * so it stays with the original; a line with no room to slow that far before
   * the next one starts slows only as far as it fits. Clips of the original
   * voice keep their own speed.
   */
  const setGroupRate = (wanted: number) => {
    const dubbed = group.filter((c) => !c.original);
    if (dubbed.length === 0) return say('Only clips are picked: they keep their own speed.');
    const target = clamp(wanted, MIN_EDIT_RATE, MAX_EDIT_RATE);
    let held = 0;
    const next = changeAll(committed, dubbed, (p) => {
      const { hi } = roomOf(p.id);
      const fits = (p.to - p.from) / Math.max(MIN_PART_SECONDS, hi - p.start);
      const rate = Math.round(Math.min(MAX_EDIT_RATE, Math.max(target, fits)) * 1000) / 1000;
      if (rate > target + 1e-3) held += 1;
      const half = (p.to - p.from) / rate / 2;
      return { ...p, rate, fadeIn: Math.min(p.fadeIn, half), fadeOut: Math.min(p.fadeOut, half) };
    });
    commit(next, `Set the speed of ${groupName(dubbed)} to ${Math.round(target * 100)}%`);
    if (held > 0) say(`${held} ${held === 1 ? 'line has' : 'lines have'} no room that slow: ${held === 1 ? 'it slows' : 'they slow'} only as far as the next line allows.`);
  };

  // ---- The line's menu, its properties and the history ----

  /** The right-click menu: where it opened, and the time under the pointer then, which Split cuts at. */
  const [menu, setMenu] = useState<{ x: number; y: number; at: number | null } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useDismiss(menu !== null, menuRef, () => setMenu(null));
  /** A line's start, speed, gain and fades in a popup over it (double-click or F2): the part, and the line's box on screen. */
  const [lineProps, setLineProps] = useState<{ id: string; left: number; right: number; top: number; bottom: number } | null>(null);
  const propsRef = useRef<HTMLDivElement>(null);
  useDismiss(lineProps !== null, propsRef, () => setLineProps(null));
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyRef = useRef<HTMLDivElement>(null);
  useDismiss(historyOpen, historyRef, () => setHistoryOpen(false));
  // The properties are of one line: picking another closes them.
  useEffect(() => {
    if (lineProps && (lineProps.id !== selected || selectedIds.length > 1)) setLineProps(null);
  }, [lineProps, selected, selectedIds.length]);

  const clipBox = (id: string) => rootRef.current?.querySelector<HTMLElement>(`[data-part="${CSS.escape(id)}"]`) ?? null;

  const openMenu = (x: number, y: number, at: number | null) => {
    setLineProps(null);
    setHistoryOpen(false);
    setMenu({ x, y, at });
  };
  const closeMenu = () => {
    setMenu(null);
    rootRef.current?.focus({ preventScroll: true });
  };
  /** Right-click on a line: it is picked (one of several picked stays with them) and its menu opens. */
  const onLaneContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (drag.current || marquee.current || rangeDrag.current) return;
    // The lane holds the pointer while pressed, so the part is found where the pointer is.
    const under = partUnder(document.elementFromPoint(e.clientX, e.clientY));
    if (!under || lockedParts.has(under.chunk.part.id)) {
      // An empty spot (or a clip on a locked track), as Resolve's: the playhead here, a marker here, pick every line, and the tracks.
      setMenu(null);
      setTrackMenu({ x: e.clientX, y: e.clientY, track: null, at: clamp(timeAt(e.clientX), zoom.start, zoom.extent) });
      return;
    }
    const id = under.chunk.part.id;
    if (selectedSet.has(id)) setSelectedIds((ids) => [...ids.filter((x) => x !== id), id]);
    else setSelected(id);
    openMenu(e.clientX, e.clientY, timeAt(e.clientX));
  };
  /** The menu key, or Shift + F10, opens the picked line's menu under it. */
  const openMenuOnCurrent = () => {
    const box = current ? clipBox(current.part.id) : null;
    if (!current || !box) return say(current ? 'Scroll to the line to open its menu.' : 'Pick a line first.');
    const r = box.getBoundingClientRect();
    openMenu(r.left + Math.min(16, r.width / 2), r.bottom + 4, null);
  };
  const openProps = (id: string) => {
    const box = clipBox(id);
    if (!box) return say('Scroll to the line to see its start, speed, gain and fades.');
    const r = box.getBoundingClientRect();
    setSelected(id);
    setMenu(null);
    setLineProps({ id, left: r.left, right: r.right, top: r.top, bottom: r.bottom });
  };
  const onLaneDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (blade || rangeTool) return;
    const under = partUnder(document.elementFromPoint(e.clientX, e.clientY));
    if (!under || lockedParts.has(under.chunk.part.id)) return;
    const zone = zoneAt(under.el, under.chunk, e.clientX, e.clientY, false);
    if ((zone === 'fadeIn' || zone === 'fadeOut') && under.chunk.part[zone] > 0) {
      const name = zone === 'fadeIn' ? 'fade in' : 'fade out';
      commit(replacePart(committed, under.chunk, { ...under.chunk.part, [zone]: 0 }), `No ${name} on line ${under.chunk.label}`);
      return;
    }
    openProps(under.chunk.part.id);
  };
  /** Split from the menu: where the pointer was when it opened, when that is inside the line; else as S does. */
  const splitHere = (at: number | null) => {
    if (!current) return;
    if (at === null || at <= current.part.start || at >= partEnd(current.part)) return act.split();
    const next = splitAt(committed, current, at);
    if (!next) return say('Too close to the edge of the line to cut there.');
    commit(next, `Split line ${current.label}`);
  };

  // The menu stays on screen, opening upward or leftward near an edge, and takes the keys.
  useLayoutEffect(() => {
    const box = menuRef.current;
    if (!menu || !box) return;
    const r = box.getBoundingClientRect();
    box.style.left = `${clamp(menu.x, 8, Math.max(8, window.innerWidth - r.width - 8))}px`;
    box.style.top = `${menu.y + r.height > window.innerHeight - 8 ? Math.max(8, menu.y - r.height) : menu.y}px`;
    // The Timing side menu opens to the left when there is no room for it on the right.
    if (box.getBoundingClientRect().right + 250 > window.innerWidth) box.dataset.subLeft = '';
    else delete box.dataset.subLeft;
    box.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  }, [menu]);
  // The properties sit over the line, or under it when there is no room above.
  useLayoutEffect(() => {
    const box = propsRef.current;
    if (!lineProps || !box) return;
    const r = box.getBoundingClientRect();
    const middle = (lineProps.left + lineProps.right) / 2;
    box.style.left = `${clamp(middle - r.width / 2, 8, Math.max(8, window.innerWidth - r.width - 8))}px`;
    box.style.top = `${lineProps.top - r.height - 8 >= 8 ? lineProps.top - r.height - 8 : lineProps.bottom + 8}px`;
  }, [lineProps]);

  /** What the menu offers for the picked line, or for all the picked lines when there are several. */
  const menuEntries = (): LineMenu => {
    if (!current) return { quick: [], list: [] };
    const several = group.length > 1;
    const dub = !current.original;
    const icon = 'w-3.5 h-3.5';
    const allMuted = group.length > 0 && group.every((c) => c.part.muted);
    const clean = <T,>(items: (T | 'rule' | false | undefined | null | '')[]) => {
      const list = items.filter(Boolean) as (T | 'rule')[];
      return list.filter((entry, n) => entry !== 'rule' || (n > 0 && n < list.length - 1 && list[n - 1] !== 'rule'));
    };
    const quick = [
      { short: 'Play', label: 'Play from here', shortcut: '/', icon: <Play className="w-4 h-4" />, run: () => onPlayFrom(Math.max(0, (several ? group[0] : current).part.start - 0.3)) },
      !several && { short: 'Split', label: 'Split here', shortcut: 'S', icon: <SquareSplitHorizontal className="w-4 h-4" />, run: () => splitHere(menu?.at ?? null) },
      !several && dub && { short: 'Align', label: 'Align to original', shortcut: 'A', icon: <AlignStartVertical className="w-4 h-4" />, run: act.align },
      !several && { short: 'Join', label: 'Join with its next part', shortcut: 'G', icon: <Link2 className="w-4 h-4" />, run: act.join },
      { short: allMuted ? 'Unmute' : 'Mute', label: `${allMuted ? 'Unmute' : 'Mute'}${several ? ' all' : ''}`, shortcut: 'M', icon: <VolumeX className="w-4 h-4" />, run: act.mute },
      (dub || several) && {
        short: several ? 'Lock' : currentLocked ? 'Unlock' : 'Lock',
        label: several ? 'Lock or unlock' : currentLocked ? 'Unlock' : 'Lock',
        shortcut: 'L',
        icon: currentLocked && !several ? <LockOpen className="w-4 h-4" /> : <Lock className="w-4 h-4" />,
        run: act.lock,
      },
    ].filter(Boolean) as LineMenu['quick'];
    const list = clean<LineMenu['list'][number]>([
      !several && dub && onOpenTakes && { label: 'Takes…', shortcut: 'T', icon: <Mic className={icon} />, run: () => openTakes() },
      swapTo && { label: swapTo === 'original' ? 'Use original' : 'Use dub', shortcut: swapKey, icon: <ArrowLeftRight className={icon} />, run: swapOriginal },
      {
        label: 'Timing',
        icon: <Clock className={icon} />,
        sub: clean<MenuItem>([
          { label: 'Split at pauses…', shortcut: 'D', icon: <ScissorsLineDashed className={icon} />, run: openSplit },
          { label: 'Tighten silences…', shortcut: 'Q', icon: <FoldHorizontal className={icon} />, run: openTighten },
          'rule',
          { label: 'Nudge 10 ms earlier', shortcut: ',', icon: <ArrowLeft className={icon} />, run: () => act.nudge(-0.01) },
          { label: 'Nudge 10 ms later', shortcut: '.', icon: <ArrowRight className={icon} />, run: () => act.nudge(0.01) },
        ]),
      },
      !several && current.file && audio?.buffers[current.file.id] && { label: 'Fit music to a length…', icon: <Music className={icon} />, run: () => setSongFitting(current.key) },
      !several && { label: dub ? 'Line settings…' : 'Clip settings…', shortcut: 'F2', icon: <SlidersHorizontal className={icon} />, run: () => openProps(current.part.id) },
      'rule',
      { label: 'Cut', shortcut: 'Ctrl + X', icon: <Scissors className={icon} />, run: () => cutParts() },
      { label: 'Copy', shortcut: 'Ctrl + C', icon: <Copy className={icon} />, run: () => copyParts() },
      { label: 'Duplicate', shortcut: 'Ctrl + D', icon: <CopyPlus className={icon} />, run: duplicate },
      hasCopiedSound() && { label: fromElsewhere(copiedNow(), copyDesk?.project) ? `Paste from “${copiedNow()?.from?.name}”` : 'Paste', shortcut: 'Ctrl + V', icon: <ClipboardPaste className={icon} />, run: paste },
      !several && dub && onDownloadLine && current.unit && { label: 'Download line (WAV)', icon: <Download className={icon} />, run: () => onDownloadLine(current.key) },
      'rule',
      (dub || several) && { label: several ? 'Reset these lines' : 'Reset line', icon: <RotateCcw className={icon} />, run: act.reset },
      { label: dub || several ? 'Remove' : current.file ? 'Remove clip' : 'Take off the dub', shortcut: 'Del', icon: <Trash2 className={icon} />, run: () => act.remove(), danger: true },
      { label: 'Ripple delete', shortcut: 'Shift + Del', icon: <FoldHorizontal className={icon} />, run: () => act.remove(true), danger: true },
    ]);
    return { quick, list };
  };

  // ---- Music as long as it should be ----
  /** The clip whose music is being fitted, by its key. */
  const [songFitting, setSongFitting] = useState<string | null>(null);
  const fitted = (() => {
    const edit = songFitting ? committed[songFitting] : undefined;
    const file = edit?.audio && trackFiles[edit.audio.file];
    const buffer = file && audio?.buffers[file.id];
    if (!edit || !file || !buffer || edit.parts.length === 0) return null;
    const parts = [...edit.parts].sort((a, b) => a.start - b.start);
    const [first, last] = [parts[0], parts[parts.length - 1]];
    const end = videoBridge?.endAt ?? sourceTotal;
    const here = getLiveTime?.() ?? currentTime;
    return {
      file,
      buffer,
      first,
      last,
      lengths: [
        ...(end - first.start > 3 ? [{ id: 'end', label: 'To the end of the video', seconds: end - first.start }] : []),
        ...(here - first.start > 3 && Math.abs(here - end) > 0.5 ? [{ id: 'here', label: 'To the playhead', seconds: here - first.start }] : []),
      ],
    };
  })();
  const useFit = (fit: MusicFit) => {
    if (!songFitting || !fitted) return;
    const parts = fittedParts(fitted.first, fitted.last, fit, () => newPartId(songFitting));
    commit(withParts(committed, songFitting, parts), `Fit ${fitted.file.name} to ${partClock(fit.seconds / (fitted.first.rate || 1))}`);
    setSongFitting(null);
    setSelected(parts[0].id);
    say(`${fitted.file.name} is ${partClock(fit.seconds / (fitted.first.rate || 1))} now, joined ${parts.length === 2 ? 'once' : `${parts.length - 1} times`} on its beat. Undo brings the clip back.`);
  };

  // ---- Tracks of outside audio ----

  /*
   * Files dropped on the timeline go on a track: dropped on a track's lane,
   * on that track where they were let go; anywhere else, on a new track
   * under the others. Several files go end to end. Snap on, the drop lands
   * on the playhead, an original line's start or a clip's edge when near one.
   * Nothing is done to a file: it plays as it is, at whatever gain and fades
   * the user gives it, and Sync never moves it.
   */
  const latest = useRef({ committed, tracks });
  latest.current = { committed, tracks };
  const [renamingTrack, setRenamingTrack] = useState<string | null>(null);
  /** `at`: opened on an empty spot of a lane, at that time (play, a marker and picking go with it). */
  const [trackMenu, setTrackMenu] = useState<{ x: number; y: number; track: string | null; at?: number; source?: boolean; /** The one lane of the dub it was opened on. */ lane?: string; /** A picture track with no menu of its own: only seeing it. */ head?: string } | null>(null);
  const trackMenuRef = useRef<HTMLDivElement>(null);
  useDismiss(trackMenu !== null, trackMenuRef, () => setTrackMenu(null));
  const fileInput = useRef<HTMLInputElement>(null);
  /** Where the file picker's files go: a track (null for a new one at `index`) at a time. */
  const fileTarget = useRef<{ track: string | null; at: number; index: number }>({ track: null, at: 0, index: 0 });
  const [fileDrop, setFileDrop] = useState<{ track: string | null; at: number; snapped: string | null; video: boolean; videoTrack?: number; over?: { track: number; top: number; left: number; on: boolean; x: number | null } } | null>(null);
  const [importing, setImporting] = useState<string | null>(null);

  const trackName = () => {
    let n = tracks.length + 1;
    while (tracks.some((track) => track.name === `Track ${n}`)) n++;
    return `Track ${n}`;
  };
  const trackColor = (among: AudioTrack[] = tracks) =>
    TRACK_COLORS.find((color) => !among.some((track) => track.color === color)) ?? TRACK_COLORS[among.length % TRACK_COLORS.length];
  const clipsOn = (trackId: string, edits: SyncEdits = committed) =>
    Object.entries(edits).filter(([key, edit]) => isAudioClip(key) && edit.audio?.track === trackId);

  /** `list` with track `id` put in `place`, at `index` among the other tracks there. */
  const placedTracks = (list: AudioTrack[], id: string, place: TrackPlace, index: number) => {
    const moving = list.find((t) => t.id === id);
    if (!moving) return list;
    const { place: _was, ...rest } = moving;
    const moved: AudioTrack = place === 'bottom' ? rest : { ...rest, place };
    const others = list.filter((t) => t.id !== id);
    const there = others.filter((t) => placeOf(t) === place);
    there.splice(clamp(index, 0, there.length), 0, moved);
    return PLACES.flatMap((p) => (p === place ? there : others.filter((t) => placeOf(t) === p)));
  };
  /** Where track `id` is: its place, and its index among the tracks there. */
  const slotOf = (id: string): Slot => {
    const track = trackById.get(id);
    const place = track ? placeOf(track) : 'bottom';
    return { place, index: tracks.filter((t) => placeOf(t) === place).findIndex((t) => t.id === id) };
  };

  /** A new track beside track `refId` (above or below it), or under the dub's other tracks. */
  const addTrack = (refId: string | null, side: 'above' | 'below' = 'below') => {
    const track: AudioTrack = { id: newTrackId(), name: trackName(), color: trackColor(), gainDb: 0 };
    const at: Slot = refId ? slotOf(refId) : { place: 'bottom', index: bottomTracks.length };
    const index = refId && side === 'below' ? at.index + 1 : at.index;
    commit(committed, `Add ${track.name}`, placedTracks([...tracks, track], track.id, at.place, index));
    setRenamingTrack(track.id);
  };
  const renameTrack = (id: string, name: string | null) => {
    setRenamingTrack(null);
    const track = trackById.get(id);
    const clean = name?.trim().slice(0, 60);
    if (!track || !clean || clean === track.name) return;
    commit(committed, `Rename ${track.name} to ${clean}`, tracks.map((t) => (t.id === id ? { ...t, name: clean } : t)));
  };
  /**
   * The slot one step up or down from track `id`: past its neighbour in its
   * place, or over into the next place (under the dub, above the dub, above
   * the Original). Null at the very top or bottom.
   */
  const stepSlot = (id: string, by: -1 | 1): Slot | null => {
    const { place, index } = slotOf(id);
    const count = tracks.filter((t) => placeOf(t) === place).length;
    const p = PLACES.indexOf(place);
    if (by < 0) {
      if (index > 0) return { place, index: index - 1 };
      if (p === 0) return null;
      const up = PLACES[p - 1];
      return { place: up, index: tracks.filter((t) => placeOf(t) === up).length };
    }
    if (index < count - 1) return { place, index: index + 1 };
    if (p === PLACES.length - 1) return null;
    return { place: PLACES[p + 1], index: 0 };
  };
  /** How a move to `to` reads in the menu: up, down, or into another place. */
  const moveWords = (id: string, to: Slot) => {
    const from = slotOf(id);
    if (to.place !== from.place) return `Move ${PLACE_WORDS[to.place]}`;
    return to.index < from.index ? 'Move up' : 'Move down';
  };
  const moveTrackTo = (id: string, to: Slot) => {
    const track = trackById.get(id);
    if (!track) return;
    const from = slotOf(id);
    const how = to.place !== from.place ? PLACE_WORDS[to.place] : to.index < from.index ? 'up' : 'down';
    commit(committed, `Move ${track.name} ${how}`, placedTracks(tracks, id, to.place, to.index));
  };
  const moveTrack = (id: string, by: -1 | 1) => {
    const to = stepSlot(id, by);
    if (to) moveTrackTo(id, to);
  };
  /*
   * A track's header dragged up or down, as in a DAW: past a few pixels it
   * is picked up, a line shows where it would go, and letting go puts it
   * there. `to` is its place among the tracks once dropped.
   */
  const [trackDrag, setTrackDrag] = useState<{ id: string; y0: number; to: Slot; moved: boolean } | null>(null);
  const trackDragRef = useRef(trackDrag);
  trackDragRef.current = trackDrag;
  /**
   * Where a track dragged to `clientY` goes: above the Original when over its
   * upper half or higher, above the dub down to the middle of the dub's own
   * lanes, else under the dub; and among the tracks there, after each one
   * whose middle is above the pointer.
   */
  const dubLanesHeight = baseLanes.reduce((sum, name) => sum + laneHeights[laneIndex.get(name) ?? 0], 0);
  const trackDropAt = (clientY: number, id: string): Slot => {
    const original = originalRowRef.current?.getBoundingClientRect();
    // The Original out of sight: above it ends where the tracks there do.
    const above = original ? original.top + original.height / 2 : topRowRef.current?.getBoundingClientRect().bottom;
    const main = laneRef.current?.getBoundingClientRect();
    const place: TrackPlace =
      above !== undefined && clientY < above ? 'top' : main && clientY < main.top + dubLanesHeight / 2 ? 'aboveDub' : 'bottom';
    const index = tracks.filter((t) => {
      if (t.id === id || placeOf(t) !== place) return false;
      const { top, bottom } = laneSpan(laneIndex.get(trackLane(t.id)) ?? 0);
      return (top + bottom) / 2 < clientY;
    }).length;
    return { place, index };
  };
  const startTrackDrag = (e: React.PointerEvent<HTMLDivElement>, id: string) => {
    setTrackDrag({ id, y0: e.clientY, to: slotOf(id), moved: false });
  };
  useEffect(() => {
    if (!trackDrag) return;
    const move = (e: PointerEvent) =>
      setTrackDrag((d) => {
        if (!d) return d;
        const moved = d.moved || Math.abs(e.clientY - d.y0) > 4;
        const to = moved ? trackDropAt(e.clientY, d.id) : d.to;
        return moved === d.moved && sameSlot(to, d.to) ? d : { ...d, moved, to };
      });
    const up = (e: PointerEvent) => {
      const d = trackDragRef.current;
      setTrackDrag(null);
      if (!d) return;
      // Let go where it was pressed: a click, which picks the track.
      if (!(d.moved || Math.abs(e.clientY - d.y0) > 4)) {
        if (e.type === 'pointerup') pickHead(d.id, e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'add' : 'one');
        return;
      }
      const to = trackDropAt(e.clientY, d.id);
      if (!sameSlot(to, slotOf(d.id))) moveTrackTo(d.id, to);
    };
    const cancel = (e: KeyboardEvent) => e.key === 'Escape' && setTrackDrag(null);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('keydown', cancel, true);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('keydown', cancel, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackDrag !== null, tracks, committed, laneTops]);
  /** Where the dragged track would land: its row, and the px top of the gap there; null when it would stay put. */
  const trackDropLine = ((): { group: LaneGroup; top: number } | null => {
    if (!trackDrag?.moved || sameSlot(trackDrag.to, slotOf(trackDrag.id))) return null;
    const { place, index } = trackDrag.to;
    const group = GROUP_OF[place];
    const others = tracks.filter((t) => t.id !== trackDrag.id && placeOf(t) === place);
    const before = others[index];
    if (before) return { group, top: laneTops[laneIndex.get(trackLane(before.id)) ?? 0] };
    const last = others[others.length - 1];
    if (last) {
      const n = laneIndex.get(trackLane(last.id)) ?? 0;
      return { group, top: laneTops[n] + laneHeights[n] };
    }
    // Nothing else there: the top of its row, or under the dub's own lanes.
    return { group, top: group === 'main' ? dubLanesHeight : 0 };
  })();

  /*
   * Tracks picked by a click on their names, as in Resolve: Delete, F2 and the
   * menu work on them. The dub's and the Original's heads can be picked too,
   * alone (DUB_LOCK, SOURCE_ROW_KEY), so Delete there says why it does nothing
   * rather than take a line picked earlier. What is picked is one or the
   * other: a track, or lines and clips.
   */
  const [pickedHeads, setPickedHeads] = useState<string[]>([]);
  const headAnchor = useRef<string | null>(null);
  const trackOrder = [...topTracks, ...midTracks, ...bottomTracks].map((t) => t.id);
  /** Every head in sight, top to bottom: in Video edit tracks of any kind are picked together, to see only those. */
  const headOrder = tv
    ? [...laneItems.flatMap((item) => ('lane' in item ? [item.lane] : item.lanes)).map((lane) => extraHeightKey(lane.key)), ...topTracks.map((t) => t.id), SOURCE_ROW_KEY, ...midTracks.map((t) => t.id), DUB_LOCK, ...bottomTracks.map((t) => t.id)]
    : trackOrder;
  const pickHead = (id: string, how: 'one' | 'add' | 'range' = 'one') => {
    const isTrack = headOrder.includes(id);
    setPickedHeads(isTrack ? pickTracks(headOrder, pickedHeads, headAnchor.current, id, how) : [id]);
    if (how !== 'range' || headAnchor.current === null) headAnchor.current = isTrack ? id : null;
    setSelected(null);
    setPick(null);
  };
  const headPicked = (id: string) => pickedHeads.includes(id) || undefined;
  /** The tracks a head stands for: the dub's is all its lanes, its clips of the original only when there are some. */
  const keysOfHeads = (heads: string[]) =>
    heads.flatMap((id) => (trackById.has(id) ? [trackLane(id)] : id === DUB_LOCK ? baseLanes.filter((name) => name !== ORIGINAL_SPEAKER || !noOriginalClips) : [id]));
  // What goes out of sight is not picked any more: Delete and the other keys only reach what is seen.
  useLayoutEffect(() => {
    if (!someHidden) return;
    const gone = new Set(chunks.filter((c) => !soundShown(laneNames[laneOfChunk(c)])).map((c) => c.part.id));
    if (selectedIds.some((id) => gone.has(id))) setSelectedIds(selectedIds.filter((id) => !gone.has(id)));
    const seen = new Set(inSight.map((t) => t.key));
    if (pickedHeads.some((id) => !keysOfHeads([id]).some((key) => seen.has(key)))) setPickedHeads(pickedHeads.filter((id) => keysOfHeads([id]).some((key) => seen.has(key))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewSig]);
  const showOnly = (keys: string[]) => {
    if (!tv) return;
    pickView(onlyTracks(tv.value, viewTracks, keys));
  };
  // A sound just put on a track out of sight, and picked: its track comes into sight with it.
  const freshPart = useFresh(useMemo(() => chunks.map((c) => c.part.id), [chunks]));
  useLayoutEffect(() => {
    if (!tv || !someHidden) return;
    const keys = [...new Set(chunks.filter((c) => selectedSet.has(c.part.id) && freshPart(c.part.id)).map((c) => laneNames[laneOfChunk(c)]))].filter((key) => !soundShown(key));
    if (keys.length > 0) pickView(withSight(tv.value, viewTracks, keys));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chunks, selectedSet]);
  /** Shift + H, as the button's own line. */
  const flipSight = () => {
    if (!tv || heightDrag.current) return;
    const next = flipView(tv.value, viewTracks, keysOfHeads(pickedHeads));
    if (next === null) return say('Click a track’s name first, Ctrl + click for more. Then Shift + H shows only those.');
    pickView(next);
  };
  /** What a track's menu says of seeing it: alone, not at all, or every one again. `count`: how many names it was opened on. */
  const sightOf = (keys: string[], count: number): SightEntry[] => {
    if (!tv) return [];
    // With the dub its empty lane for clips of the original goes too.
    const less = withoutSight(tv.value, viewTracks, multi && baseLanes.every((name) => name === ORIGINAL_SPEAKER || keys.includes(name)) ? [...keys, ORIGINAL_SPEAKER] : keys);
    return [
      { label: count > 1 ? `Show only these ${count} tracks` : 'Show only this track', shortcut: 'Shift H', icon: Eye, on: () => showOnly(keys), disabled: !inSight.some((t) => !keys.includes(t.key)) },
      { label: count > 1 ? 'Hide these tracks' : 'Hide this track', icon: EyeOff, on: () => { setPickedHeads([]); pickView(less); }, disabled: less === null },
      ...(someHidden ? [{ label: 'Show every track', icon: Rows3, on: () => pickView('all') }] : []),
    ];
  };
  /** The same for the head `id`, or for all that are picked when it is one of them. */
  const sightFor = (id: string) => {
    const heads = pickedHeads.includes(id) ? pickedHeads : [id];
    return sightOf(keysOfHeads(heads), heads.length);
  };
  /** What makes the dub's and the Original's heads pickable, with their menu. */
  const headProps = (id: string, source = false) => ({
    'data-track-head': '',
    'data-head-picked': headPicked(id),
    onClick: (e: React.MouseEvent) => {
      if (!(e.target as HTMLElement).closest('button, input')) pickHead(id, !tv ? 'one' : e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'add' : 'one');
    },
    onContextMenu: audio || tv
      ? (e: React.MouseEvent) => {
          e.preventDefault();
          if (!tv || !pickedHeads.includes(id)) pickHead(id);
          const lane = (e.target as HTMLElement).closest<HTMLElement>('[data-lane-name]')?.dataset.laneName;
          setTrackMenu({ x: e.clientX, y: e.clientY, track: null, source, ...(lane !== undefined && { lane }) });
        }
      : undefined,
  });
  // A press anywhere else, or a line picked by a key, lets the tracks go.
  useEffect(() => {
    if (pickedHeads.length === 0) return;
    const away = (e: PointerEvent) => {
      if (!(e.target as HTMLElement | null)?.closest?.('[data-track-head], [data-track-menu], [data-track-view], [role="listbox"][aria-label="Tracks shown"]')) setPickedHeads([]);
    };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, [pickedHeads.length === 0]);
  useEffect(() => {
    if (selectedIds.length > 0) setPickedHeads((was) => (was.length > 0 ? [] : was));
  }, [selectedIds]);

  const deleteTracks = (ids: string[]) => {
    const gone = tracks.filter((t) => ids.includes(t.id));
    if (gone.length === 0) return;
    const clips = clipCount(committed, ids);
    const next = withoutTracks(tracks, committed, ids);
    const what = gone.length === 1 ? gone[0].name : `${gone.length} tracks`;
    setPickedHeads([]);
    setSelected(null);
    commit(next.edits, `Delete ${what}`, next.tracks);
    say(`${what} deleted${clips > 0 ? `, with ${clips === 1 ? 'its clip' : `${clips} clips`}` : ''}. Undo brings ${gone.length === 1 ? 'it' : 'them'} back.`);
  };
  /** Tracks with clips on them, waiting for a yes. */
  const [deleting, setDeleting] = useState<{ ids: string[]; name: string; clips: number } | null>(null);
  const closeDeleting = () => {
    setDeleting(null);
    rootRef.current?.focus({ preventScroll: true });
  };
  /** Deletes the tracks `ids`: at once when nothing is on them, else after asking. */
  const askDeleteTracks = (ids: string[]) => {
    if (ids.includes(SOURCE_ROW_KEY)) return say('The Original stays: M on its name mutes it.');
    if (ids.includes(DUB_LOCK)) return say("The dub is not a track to delete: pick its lines to take them off.");
    if (ids.some((id) => id.startsWith('x:'))) return say('Delete takes added sound tracks away. For a picture, text or caption track, right-click its name.');
    const gone = tracks.filter((t) => ids.includes(t.id));
    const held = gone.find((t) => trackLocked(t.id));
    if (held) return sayLocked(trackLane(held.id));
    const clips = clipCount(committed, ids);
    if (clips === 0) return deleteTracks(ids);
    setDeleting({ ids: gone.map((t) => t.id), name: gone.length === 1 ? gone[0].name : `${gone.length} tracks`, clips });
  };
  const empties = emptyTracks(tracks, committed, lockSet);
  const deleteEmptyTracks = () => {
    if (empties.length === 0) return;
    setPickedHeads([]);
    commit(committed, `Delete ${empties.length === 1 ? empties[0].name : `${empties.length} empty tracks`}`, tracks.filter((t) => !empties.includes(t)));
    say(`${empties.length === 1 ? `${empties[0].name}, empty,` : `${empties.length} empty tracks`} deleted. Undo brings ${empties.length === 1 ? 'it' : 'them'} back.`);
  };
  const copyTrack = (id: string) => {
    const made = duplicateTrack(tracks, committed, id, {
      track: newTrackId(),
      clip: () => `${Date.now().toString(36)}${(partCounter++).toString(36)}`,
      part: newPartId,
    });
    if (!made) return;
    commit(made.edits, `Duplicate ${trackById.get(id)?.name ?? 'track'}`, made.tracks);
    pickHead(made.copy.id);
    say(`${made.copy.name} is under it. Undo takes it away.`);
  };
  /** The beats of a track's music on the ruler, on or off. */
  const markBeats = (id: string) => {
    const track = trackById.get(id);
    if (!track) return;
    const { beats: was, ...rest } = track;
    commit(committed, was ? `Beat marks off: ${track.name}` : `Beat marks: ${track.name}`, tracks.map((t) => (t.id !== id ? t : was ? rest : { ...rest, beats: true })));
    if (was) return say('Beat marks taken off.');
    say(`Reading the beat of ${track.name}…`);
    void beats.read(id).then((r) => say(r.bpm ? `${track.name}: ${r.bpm} beats a minute. The marks are on the ruler${snap ? ', and the magnet holds there' : ''}.` : r.clips ? `No steady beat was found in ${track.name}, so there are no marks.` : `${track.name} has no sound on it yet: its beats are marked when it does.`));
  };
  const tintTracks = (ids: string[], tint: string | null) =>
    commit(
      committed,
      `Colour ${ids.length === 1 ? trackById.get(ids[0])?.name ?? 'track' : `${ids.length} tracks`}`,
      tracks.map((t) => {
        if (!ids.includes(t.id)) return t;
        const { tint: _was, ...rest } = t;
        return tint ? { ...rest, tint } : rest;
      })
    );

  /** The keys a picked track takes, wherever the focus is; not while typing or with a window open over the timeline. */
  const isFlipKey = (e: KeyboardEvent) => Boolean(tv) && e.shiftKey && e.code === 'KeyH';
  const takesHeadKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || trackMenu) return false;
    if (!isFlipKey(e) && (pickedHeads.length === 0 || !['Delete', 'Backspace', 'F2', 'Escape'].includes(e.key))) return false;
    if ((e.target as HTMLElement | null)?.closest?.('input:not([type="range"]), textarea, select, [contenteditable="true"]')) return false;
    if (document.querySelector('.ms-root, [role="menu"]')) return false;
    return ![...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].some((box) => !box.contains(rootRef.current));
  };
  // The user's own keys, while a timeline is on screen.
  useEffect(() => hearOwnKeys(), []);
  const headKeys = useRef<(e: KeyboardEvent) => void>(() => {});
  headKeys.current = (e) => {
    if (!takesHeadKey(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (isFlipKey(e)) {
      if (!e.repeat) flipSight();
    } else if (e.key === 'Escape') setPickedHeads([]);
    else if (e.key !== 'F2') askDeleteTracks(pickedHeads);
    else if (pickedHeads.length === 1 && trackById.has(pickedHeads[0])) setRenamingTrack(pickedHeads[0]);
    else if (pickedHeads[0].startsWith('x:') && pickedHeads.length === 1) say('F2 renames added sound tracks. Double-click a video track’s name to rename it.');
    else say(pickedHeads.length > 1 ? 'Pick one track to rename it.' : 'Its name is the language and the original: only added tracks are renamed.');
  };
  useEffect(() => {
    const listener = (e: KeyboardEvent) => headKeys.current(e);
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, []);
  const setTrackLine = (id: string, line: VolumeKey[] | undefined) => {
    const track = trackById.get(id);
    if (!track) return;
    const { line: _was, ...rest } = track;
    commit(committed, `${line ? 'Volume line' : 'Clear the volume line'} of ${track.name}`, tracks.map((t) => (t.id !== id ? t : line ? { ...rest, line } : rest)));
  };
  /** The bus a track goes to in the mix; Music is the start. */
  const sendTrack = (id: string, bus: string, name: string) => {
    const track = trackById.get(id);
    if (!track) return;
    const { bus: _was, ...rest } = track;
    commit(committed, `${track.name} to ${name}`, tracks.map((t) => (t.id !== id ? t : bus === 'music' ? rest : { ...rest, bus })));
    say(`${track.name} goes to ${name} now.`);
  };
  const setTrackLevel = (id: string, db: number) => {
    const track = trackById.get(id);
    if (!track) return;
    commit(committed, `Set the level of ${track.name}`, tracks.map((t) => (t.id === id ? { ...t, gainDb: clamp(db, MIN_SPEAKER_DB, MAX_SPEAKER_DB) } : t)));
  };

  const isAudioFile = (file: File) => kindOf(file) === 'audio' || /\.webm$/i.test(file.name);
  const baseName = (name: string) => name.replace(/\.[^.]+$/, '').trim() || 'Track';

  /** Puts `files` on track `trackId` (null: a new track at `index`) from `at`, end to end. */
  const addAudio = async (files: File[], at: number, trackId: string | null, index = tracks.length) => {
    if (!audio) return;
    if (trackLocked(trackId)) return sayLocked(trackLane(trackId!));
    const wanted = files.filter(isAudioFile);
    if (wanted.length === 0) {
      say(files.length > 0 ? `${files[0].name} is not an audio file. Drop a WAV, MP3, FLAC, M4A or OGG.` : 'Drop an audio file.');
      return;
    }
    setImporting(wanted.length === 1 ? wanted[0].name : `${wanted.length} files`);
    let infos: AudioFileInfo[] = [];
    try {
      infos = await audio.onImport(wanted);
    } catch (error) {
      say(error instanceof Error ? error.message : 'Could not read the audio.');
      return;
    } finally {
      setImporting(null);
    }
    if (infos.length === 0) return;
    // Read again after the wait: an edit made meanwhile stays.
    const { committed: base, tracks: nowTracks } = latest.current;
    let list = nowTracks;
    let id = trackId && nowTracks.some((t) => t.id === trackId) ? trackId : null;
    if (!id) {
      const track: AudioTrack = { id: newTrackId(), name: baseName(infos[0].name), color: trackColor(nowTracks), gainDb: 0 };
      list = [...nowTracks.slice(0, index), track, ...nowTracks.slice(index)];
      id = track.id;
    }
    let next = base;
    let t = Math.max(0, at);
    const ids: string[] = [];
    for (const info of infos) {
      const key = `${AUDIO_CLIP_PREFIX}${Date.now().toString(36)}${(partCounter++).toString(36)}`;
      const part: SyncEditPart = { id: newPartId(key), start: t, from: 0, to: info.duration, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false };
      next = { ...next, [key]: { audio: { file: info.id, track: id }, parts: [part], locked: true } };
      ids.push(part.id);
      t += info.duration;
    }
    const name = list.find((track) => track.id === id)?.name ?? 'the track';
    const what = infos.length === 1 ? infos[0].name : `${infos.length} files`;
    latest.current = { committed: next, tracks: list };
    commit(next, `Add ${what} to ${name}`, list === nowTracks ? undefined : list);
    setSelectedIds(ids);
    // Said plainly when the file's rate or channels differ from the dub's: that is how the mixed file will have it.
    const differ = infos.find((info) => info.sampleRate !== rate || info.channels > 1);
    const note = differ
      ? ` ${differ.name} is ${differ.sampleRate / 1000} kHz ${differ.channels > 1 ? 'stereo' : 'mono'}: the Dub + tracks file has it at ${rate / 1000} kHz mono, as the dub is.`
      : '';
    say(`${what} on ${name} at ${formatTime(Math.max(0, at))}.${note}`);
  };

  const placeSound = async (file: File, at: number, name: string): Promise<string | null> => {
    if (!audio) return null;
    let info: AudioFileInfo | undefined;
    try {
      [info] = await audio.onImport([file]);
    } catch (error) {
      say(error instanceof Error ? error.message : 'Could not read the audio.');
    }
    if (!info) return null;
    const { committed: base, tracks: list } = latest.current;
    const start = Math.max(0, at);
    const free = (id: string) => clipsOn(id, base).every(([, edit]) => edit.parts.every((p) => p.start >= start + info.duration - 1e-3 || p.start + partLength(p) <= start + 1e-3));
    const held = list.find((t) => !t.videoInsertId && !trackLocked(t.id) && new RegExp(`^${name}( \\d+)?$`).test(t.name) && free(t.id));
    const same = list.filter((t) => t.name.startsWith(name)).length;
    const track: AudioTrack = held ?? { id: newTrackId(), name: same ? `${name} ${same + 1}` : name, color: trackColor(list), gainDb: 0 };
    const key = `${AUDIO_CLIP_PREFIX}${Date.now().toString(36)}${(partCounter++).toString(36)}`;
    const part: SyncEditPart = { id: newPartId(key), start, from: 0, to: info.duration, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false };
    const next = { ...base, [key]: { audio: { file: info.id, track: track.id }, parts: [part], locked: true } };
    const tracksNext = held ? list : [...list, track];
    latest.current = { committed: next, tracks: tracksNext };
    commit(next, `Add ${info.name} to ${track.name}`, held ? undefined : tracksNext);
    setSelectedIds([part.id]);
    return key;
  };
  const dropSound = (key: string) => {
    const { committed: base, tracks: list } = latest.current;
    const track = base[key]?.audio?.track;
    if (!track) return;
    const { [key]: _gone, ...next } = base;
    const empty = clipsOn(track, next).length === 0;
    const tracksNext = empty ? list.filter((t) => t.id !== track) : list;
    latest.current = { committed: next, tracks: tracksNext };
    commit(next, 'Remove the sound', empty ? tracksNext : undefined);
  };

  /** Where files dragged over the timeline would go, from the pointer. */
  const dropTarget = (clientX: number, clientY: number): { track: string | null; at: number; snapped: string | null } => {
    const r = laneRef.current?.getBoundingClientRect();
    const inside = Boolean(r && clientX >= r.left && clientX <= r.right);
    const lane = inside && overLanes(clientY) ? laneNames[laneAt(clientY)] : undefined;
    const track = lane ? trackOfLane(lane) : null;
    const raw = inside ? Math.max(0, timeAt(clientX)) : currentTime;
    const hit = inside ? snapNear([{ t: raw, kinds: ['playhead', 'edge', 'start', 'beat'] }], new Set()) : null;
    return { track, at: Math.max(0, raw + (hit?.delta ?? 0)), snapped: inside ? hit?.label ?? null : 'playhead' };
  };
  const draggingFiles = (e: React.DragEvent) =>
    e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes(MEDIA_DRAG_TYPE);
  const droppedVideoTrack = (e: React.DragEvent) => {
    const track = Number((e.target as HTMLElement).closest('[data-video-track]')?.getAttribute('data-video-track'));
    return Number.isFinite(track) && track >= 1 ? track : undefined;
  };
  /** The track a file held over the top video track would make, and whether it is held there. */
  const trackAbove = (e: React.DragEvent) => {
    const rows = [...(rootRef.current?.querySelectorAll<HTMLElement>('[data-lane-row][data-video-track]') ?? [])];
    if (!onDropVideo || rows.length === 0) return null;
    const pane = rows[0].closest('[data-track-pane]')?.getBoundingClientRect();
    const seen = rows.map((row) => {
      const { top, bottom } = row.getBoundingClientRect();
      const track = Number(row.dataset.videoTrack);
      return { track, top, bottom, empty: !extraLanes?.some((lane) => lane.videoTrack === track && (lane.bars?.length ?? 0) > 0) };
    });
    // A track out of sight counts too, so a new one goes over the real top one.
    const unseen = (extraLanes ?? []).filter((lane) => lane.videoTrack !== undefined && !seen.some((s) => s.track === lane.videoTrack)).map((lane) => ({ track: lane.videoTrack!, top: 0, bottom: 0, empty: !lane.bars?.length }));
    const over = trackOver([...seen, ...unseen], pane?.top ?? -Infinity);
    const { left, width } = rows[0].getBoundingClientRect();
    // Over the tracks and the ruler, not the bar of tools above them: there it goes where it always did.
    const from = splitBoxRef.current?.getBoundingClientRect().top ?? -Infinity;
    return over && { ...over, left, width, on: e.clientY < over.edge && e.clientY >= from };
  };
  const onFileDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!draggingFiles(e)) return;
    const above = trackAbove(e);
    const overVideoLane = (e.target as HTMLElement).closest('[data-video-drop]') !== null || Boolean(above?.on);
    const videoTrack = droppedVideoTrack(e) ?? (above?.on ? above.track : undefined);
    const items = [...e.dataTransfer.items].filter((item) => item.kind === 'file');
    const video = Boolean(onDropVideo) && (items.some((item) => /^(video|image)\//i.test(item.type)) || (overVideoLane && (items.length === 0 || items.some((item) => !item.type || item.type === 'application/octet-stream'))));
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const split = splitBoxRef.current?.getBoundingClientRect();
    const target = dropTarget(e.clientX, e.clientY);
    const x = (pct(target.at) / 100) * (above?.width ?? 0);
    const over = video && above?.fresh && split ? { track: above.track, top: above.edge - split.top, left: above.left - split.left, on: above.on, x: above.on && x >= 0 && x <= above.width ? x : null } : undefined;
    const next = { ...target, video, videoTrack, over };
    setFileDrop((was) => (was && was.video === next.video && was.videoTrack === next.videoTrack && was.over?.on === next.over?.on && was.over?.top === next.over?.top && was.track === next.track && Math.abs(was.at - next.at) < 1e-4 && was.snapped === next.snapped ? was : next));
  };
  const onFileDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!draggingFiles(e)) return;
    // Only leaving the editor ends it, not moving from one of its children to another.
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFileDrop(null);
  };
  const onFileDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!draggingFiles(e)) return;
    e.preventDefault();
    const target = dropTarget(e.clientX, e.clientY);
    const above = trackAbove(e);
    setFileDrop(null);
    const files = droppedFiles(e.dataTransfer, videoBridge?.mediaFile);
    if (!files.length) return say('Could not read the dropped file. Try Import or the + button in the media bin.');
    const videos = onDropVideo ? files.filter((file) => ['image', 'video'].includes(kindOf(file) ?? '')) : [];
    if (videos.length > 0) onDropVideo?.(videos, target.at, droppedVideoTrack(e) ?? (above?.on ? above.track : undefined));
    const other = videos.length > 0 ? files.filter((file) => kindOf(file) === 'audio') : files;
    if (audio && other.length > 0) void addAudio(other, target.at, target.track);
  };
  /** Opens the file picker for audio to go on `track` (null: a new one at `index`) at the playhead. */
  const pickAudio = (track: string | null, index = tracks.length) => {
    fileTarget.current = { track, at: currentTime, index };
    fileInput.current?.click();
  };

  const lockEntry = (key: string): MenuItem => {
    const on = lockSet.has(key);
    const what = key === DUB_LOCK ? 'the dub' : 'track';
    return { label: `${on ? 'Unlock' : 'Lock'} ${what}`, icon: on ? <LockOpen className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />, run: () => toggleLock(key) };
  };

  /** What a track's menu offers; on the dub's own lanes, adding and its lock. */
  const trackMenuEntries = (id: string | null, at?: number, source = false, lane?: string): TrackMenuEntry[] => {
    const dubHead = source ? SOURCE_ROW_KEY : DUB_LOCK;
    /** Seeing it alone or not at all, first in a track's menu (Video edit); opened on one of the dub's lanes, that lane. */
    const sight = (at !== undefined ? [] : id ? sightFor(id) : lane !== undefined && pickedHeads.length < 2 ? sightOf([lane], 1) : sightFor(dubHead))
      .map(({ icon: Icon, on, disabled, ...rest }): TrackMenuEntry => ({ ...rest, icon: <Icon className="w-3.5 h-3.5" />, run: on, off: disabled }));
    if (sight.length > 0) sight.push('rule');
    /** Small, Medium and Large for the tracks `keys`. */
    const heightRow = (keys: string[]): TrackMenuEntry => ({
      heights: TRACK_SHARES.map(([name, short, share]) => ({
        name,
        short,
        on: keys.every((key) => (share === 1 ? heights[key] === undefined : heights[key] === clampHeight(key, ownHeight(key) * share))),
        pick: () => sizeTracks(keys, share),
      })),
    });
    const emptyEntry: TrackMenuEntry = {
      label: `Delete all empty tracks${empties.length > 0 ? ` (${empties.length})` : ''}`,
      icon: <Trash2 className="w-3.5 h-3.5" />,
      run: deleteEmptyTracks,
      danger: true,
      off: empties.length === 0,
    };
    const icon = 'w-3.5 h-3.5';
    const index = id ? tracks.findIndex((t) => t.id === id) : -1;
    const background: MenuEntry[] = onOpenBackground
      ? [{ label: backgroundKept ? 'Background…' : 'Keep background…', icon: <Music className={icon} />, run: onOpenBackground }]
      : [];
    if (!id || index < 0) {
      const here: MenuEntry[] =
        at === undefined
          ? []
          : [
              { label: 'Move the playhead here', icon: <Play className={icon} />, run: () => onSeek(at) },
              ...(onMarkersChange ? [{ label: 'Add marker here', shortcut: 'M', icon: <Flag className={icon} />, run: () => addMarker(at) }] : []),
              ...(chunks.length > 0
                ? [{ label: 'Pick every line', shortcut: 'Ctrl A', icon: <ListChecks className={icon} />, run: () => {
                    act.selectAll();
                  } }]
                : []),
            ];
      const add: TrackMenuEntry[] = audio
        ? [
            { label: 'Add audio…', icon: <FileAudio className={icon} />, run: () => pickAudio(null) },
            { label: 'Add track', icon: <Plus className={icon} />, run: () => addTrack(null) },
            ...background,
          ]
        : [];
      // On the dub's name: its lock too.
      if (at === undefined) {
        add.push(...(add.length > 0 ? ['rule' as const] : []), heightRow(source ? [SOURCE_ROW_KEY] : baseLanes));
        if (!source && onLockedLanesChange) add.push('rule', lockEntry(DUB_LOCK));
        if (audio) add.push('rule', emptyEntry);
      }
      return here.length > 0 && add.length > 0 ? [...here, 'rule', ...add] : [...here, ...sight, ...add];
    }
    // Several picked: only what goes to all of them.
    const all = pickedHeads.includes(id) ? pickedHeads.filter((p) => trackById.has(p)) : [id];
    const colourRow: TrackMenuEntry = {
      colours: [
        { value: null, name: 'As the others', on: all.every((t) => !trackById.get(t)?.tint), pick: () => tintTracks(all, null) },
        ...TINTS.map(([value, name]) => ({ value, name, on: all.every((t) => trackById.get(t)?.tint === value), pick: () => tintTracks(all, value) })),
      ],
    };
    const looks: TrackMenuEntry[] = [colourRow, heightRow(all.map(trackLane))];
    if (all.length > 1)
      return [
        ...sight,
        ...looks,
        'rule',
        { label: `Delete ${all.length} tracks`, shortcut: 'Del', icon: <Trash2 className={icon} />, run: () => askDeleteTracks(all), danger: true },
        emptyEntry,
      ];
    const list: TrackMenuEntry[] = [
      ...sight,
      { label: 'Add audio…', icon: <FileAudio className={icon} />, run: () => pickAudio(id) },
      { label: 'Add track below', icon: <Plus className={icon} />, run: () => addTrack(id, 'below') },
      { label: 'Add track above', icon: <ArrowUp className={icon} />, run: () => addTrack(id, 'above') },
      { label: 'Duplicate track', icon: <CopyPlus className={icon} />, run: () => copyTrack(id) },
      { label: 'Rename', shortcut: 'F2', icon: <Pencil className={icon} />, run: () => setRenamingTrack(id) },
      { label: trackById.get(id)?.beats ? 'Beat marks: take off' : 'Beat marks on the ruler', icon: <Metronome className={icon} />, run: () => markBeats(id) },
      { label: linesOn ? 'Volume lines: put away' : 'Volume line', shortcut: 'Alt V', icon: <Spline className={icon} />, run: toggleLines },
      ...(trackById.get(id)?.line ? [{ label: 'Clear the volume line', icon: <RotateCcw className={icon} />, run: () => setTrackLine(id, undefined) }] : []),
      'rule',
      ...(videoBridge?.buses
        ? [
            ...videoBridge.buses.list.map((b): TrackMenuEntry => {
              const on = (trackById.get(id)?.bus ?? 'music') === b.id;
              return { label: `To ${b.name}${on ? ' ✓' : ''}`, icon: <SlidersVertical className={icon} />, run: () => sendTrack(id, b.id, b.name), off: on };
            }),
            { label: 'To a new bus…', icon: <Plus className={icon} />, run: () => videoBridge.buses!.onNew(id) },
            'rule' as const,
          ]
        : []),
    ];
    const up = stepSlot(id, -1);
    const down = stepSlot(id, 1);
    if (up) list.push({ label: moveWords(id, up), icon: <ArrowUp className={icon} />, run: () => moveTrackTo(id, up) });
    if (down) list.push({ label: moveWords(id, down), icon: <ArrowDown className={icon} />, run: () => moveTrackTo(id, down) });
    if (up || down) list.push('rule');
    list.push(...looks);
    if (onLockedLanesChange) list.push('rule', lockEntry(trackLane(id)));
    list.push('rule', { label: 'Delete track', shortcut: 'Del', icon: <Trash2 className={icon} />, run: () => askDeleteTracks([id]), danger: true }, emptyEntry);
    return list.filter((entry, n) => entry !== 'rule' || (n > 0 && n < list.length - 1 && list[n - 1] !== 'rule'));
  };
  const trackEntries: TrackMenuEntry[] = !trackMenu
    ? []
    : trackMenu.head
    ? sightFor(trackMenu.head).map(({ icon: Icon, on, disabled, ...rest }) => ({ ...rest, icon: <Icon className="w-3.5 h-3.5" />, run: on, off: disabled }))
    : trackMenuEntries(trackMenu.track, trackMenu.at, trackMenu.source, trackMenu.lane);
  const closeTrackMenu = () => {
    setTrackMenu(null);
    rootRef.current?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    const box = trackMenuRef.current;
    if (!trackMenu || !box) return;
    const r = box.getBoundingClientRect();
    box.style.left = `${clamp(trackMenu.x, 8, Math.max(8, window.innerWidth - r.width - 8))}px`;
    box.style.top = `${trackMenu.y + r.height > window.innerHeight - 8 ? Math.max(8, trackMenu.y - r.height) : trackMenu.y}px`;
    box.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  }, [trackMenu]);

  /**
   * A clip on a track dragged up or down onto another track's lane: the parts
   * being moved go there. A part of a split clip moved alone becomes a clip
   * of its own, so its other parts stay on their track.
   */
  const toTrack = (base: SyncEdits, movers: Chunk[], trackId: string): SyncEdits => {
    let next = base;
    const byKey = new Map<string, Set<string>>();
    for (const c of movers) {
      if (!c.file || trackOfLane(c.lane) === trackId) continue;
      if (!byKey.has(c.key)) byKey.set(c.key, new Set());
      byKey.get(c.key)!.add(c.part.id);
    }
    for (const [key, ids] of byKey) {
      const edit = next[key];
      if (!edit?.audio) continue;
      const moving = edit.parts.filter((part) => ids.has(part.id));
      const staying = edit.parts.filter((part) => !ids.has(part.id));
      if (staying.length === 0) {
        next = { ...next, [key]: { ...edit, audio: { ...edit.audio, track: trackId } } };
      } else {
        const newKey = `${AUDIO_CLIP_PREFIX}${Date.now().toString(36)}${(partCounter++).toString(36)}`;
        next = { ...next, [key]: { ...edit, parts: staying }, [newKey]: { audio: { ...edit.audio, track: trackId }, parts: moving, locked: true } };
      }
    }
    return next;
  };

  // ---- Clips of the original ----

  /*
   * A drag across the Original lane picks a stretch of it; a drag starting
   * on the picked stretch carries it down, and letting go over the dub puts
   * it there as a clip of the original, where it was dropped. Ctrl + C copies
   * the picked stretch and Ctrl + V puts it at the playhead.
   */
  const [pick, setPick] = useState<{ from: number; to: number } | null>(null);
  // A press anywhere else on the timeline (V1, the clips, the ruler, the headers) lets go of the picked stretch, as in Resolve.
  useEffect(() => {
    const root = rootRef.current;
    if (!pick || !root) return;
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || originalRowRef.current?.contains(e.target as Node)) return;
      setPick(null);
    };
    root.addEventListener('pointerdown', down, true);
    return () => root.removeEventListener('pointerdown', down, true);
  }, [pick]);
  /** Which was picked last, a stretch of the original or lines: what Ctrl + C copies when both are. */
  const lastPicked = useRef<'original' | 'parts'>('parts');
  useEffect(() => {
    if (pick) lastPicked.current = 'original';
  }, [pick]);
  useEffect(() => {
    if (selectedIds.length > 0) lastPicked.current = 'parts';
  }, [selectedIds]);
  // `at`: where the press was, for a click to seek to, past the end of the original too.
  const originalDrag = useRef<{ kind: 'pick' | 'carry'; t0: number; at: number; grab: number; moved: boolean } | null>(null);
  /** Where a carried stretch would land, while it is over the dub lane. */
  const [carry, setCarry] = useState<{ start: number; length: number; home: boolean } | null>(null);

  /**
   * Where a stretch `length` long dropped at `at` goes on the dub: exactly
   * there, all of it. Nothing is trimmed and a line in the way does not stop
   * it: both are heard there (the render mixes them) and the overlap is drawn,
   * so the user trims whichever they like. `over` names what it plays over.
   */
  const placeOriginal = (at: number, length: number) => {
    const start = Math.max(0, at);
    const end = start + length;
    // With several speakers a clip of the original goes on its own lane, so only other clips share it.
    const playing = chunks.filter((c) => !c.part.muted && (multi ? c.lane === ORIGINAL_SPEAKER : !c.file));
    const over = playing
      .filter((c) => c.part.start < end - 1e-6 && partEnd(c.part) > start + 1e-6)
      .map((c) => `${c.original ? 'clip' : 'line'} ${c.label}`);
    return { start, length, over };
  };

  /** Puts `length` seconds of the original from `from` on the dub at `start`, as a clip of its own. */
  const putOriginal = (from: number, length: number, start: number, over: string[]) => {
    if (dubLocked) return sayLocked(DUB_LOCK);
    if (runs) {
      // Picked on the timeline: the stretch of the file that plays there, as far as its piece of V1 goes.
      const run = runAt(runs, from) ?? nextRun(runs, from);
      const late = run ? Math.max(0, run.at - from) : length;
      if (!run || late >= length) return say('V1 is empty there: there is no original to put on the dub.');
      length = Math.min(length - late, runEnd(run) - Math.max(from, run.at));
      start += late;
      from = run.from + Math.max(0, from - run.at);
    }
    const key = `${ORIGINAL_CLIP_PREFIX}${Date.now().toString(36)}${(partCounter++).toString(36)}`;
    const part: SyncEditPart = { id: newPartId(key), start, from, to: from + length, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false };
    commit(withParts(committed, key, [part]), `Put the original ${formatTime(from)} on the dub at ${formatTime(start)}`);
    setSelected(part.id);
    say(
      over.length > 0
        ? `Put on the dub, all ${length.toFixed(2)} s. It plays over ${over.join(', ')}: trim either one's edge if you want only one heard.`
        : `Put on the dub, all ${length.toFixed(2)} s. Drag its edges to trim it, or Del to take it off.`
    );
  };

  /*
   * Use original (O): a picked line of the dub plays the original's own voice
   * where it is, in one step instead of picking a stretch of the Original and
   * dragging it down. The original's stretch for the line goes on at its own
   * time, in sync with the picture, as a clip of the original named after the
   * line ("4 · Original") on the line's lane; its edges trim it as any clip's.
   * The line is muted, locked (so Sync again leaves it) and not drawn: nothing
   * of its take is lost. Use dub (O again, or Del on the clip) puts it back.
   */
  const backToDub = (base: SyncEdits, clipKeys: string[]) => {
    let next = { ...base };
    const back: string[] = [];
    for (const clipKey of clipKeys) {
      const stand = next[clipKey]?.standsFor;
      delete next[clipKey];
      const line = stand && lines.find((l) => l.key === stand.line);
      if (!stand || !line) continue;
      back.push(stand.line);
      if (!stand.hadEdit) {
        delete next[stand.line];
        continue;
      }
      const muted = new Set(stand.muted);
      next = { ...next, [stand.line]: { ...next[stand.line], parts: partsOf(next, line, rate).map((p) => (muted.has(p.id) ? { ...p, muted: false } : p)), locked: stand.locked } };
    }
    return { next, back };
  };
  const lineNumber = (key: string) => `${(unitIndexByKey.get(key) ?? 0) + 1}`;
  const swapOriginal = () => {
    if (group.length === 0) return say(`Pick a line of the dub, then ${compactVideo ? '⇄' : 'O'}: it plays the original there.`);
    const dubKeys = [...new Set(group.filter((c) => !c.original).map((c) => c.key))];
    if (dubKeys.length === 0) {
      const stands = [...new Set(group.filter((c) => c.standsFor !== undefined).map((c) => c.key))];
      if (stands.length === 0) return say(group[0].file ? 'A clip on a track stands in for no line of the dub.' : 'This clip of the original stands in for no line of the dub. Del takes it off.');
      const { next, back } = backToDub(committed, stands);
      const names = back.map(lineNumber);
      commit(next, names.length === 1 ? `Use the dub for line ${names[0]}` : `Use the dub for ${names.length} lines`);
      setSelectedIds(back.flatMap((key) => partsOf(next, lines.find((l) => l.key === key)!, rate).map((p) => p.id)));
      say(`${names.length === 1 ? `Line ${names[0]} plays` : `${names.length} lines play`} the dub again. ${compactVideo ? '⇄' : 'O'} puts the original back.`);
      return;
    }
    let next = committed;
    const made: string[] = [];
    const names: string[] = [];
    for (const key of dubKeys) {
      const unit = unitByKey.get(key);
      const line = lines.find((l) => l.key === key);
      if (!unit || !line) continue;
      if (unit.cutAway) continue;
      // In the original's own file its sentence is where it was before its piece of V1 moved.
      const said = sentenceParts(unit, runs, sourceSeconds).filter(({ from, to }) => to - from >= MIN_PART_SECONDS);
      if (said.length === 0) continue;
      const parts = partsOf(next, line, rate);
      const stand = { line: key, muted: parts.filter((p) => !p.muted).map((p) => p.id), hadEdit: Boolean(next[key]), locked: next[key]?.locked ?? false };
      next = withParts(next, key, parts.map((p) => ({ ...p, muted: true })));
      const clipKey = `${ORIGINAL_CLIP_PREFIX}${Date.now().toString(36)}${(partCounter++).toString(36)}`;
      const clip = said.map((s): SyncEditPart => ({ id: newPartId(clipKey), ...s, rate: 1, gainDb: 0, fadeIn: 0, fadeOut: 0, muted: false }));
      next = { ...next, [clipKey]: { parts: clip, locked: true, standsFor: stand } };
      made.push(...clip.map((p) => p.id));
      names.push(lineNumber(key));
    }
    if (made.length === 0) return say('This line has no stretch of the original to use.');
    commit(next, names.length === 1 ? `Use the original for line ${names[0]}` : `Use the original for ${names.length} lines`);
    setSelectedIds(made);
    say(`${names.length === 1 ? `Line ${names[0]} plays` : `${names.length} lines play`} the original, where it was said. Drag an edge for more or less of it; ${compactVideo ? '⇄' : 'O'} brings the dub back.`);
  };
  /** What O does for the picked parts: 'original' for lines of the dub, 'dub' for clips standing in for one. */
  const swapTo = group.some((c) => !c.original) ? 'original' : group.some((c) => c.standsFor !== undefined) ? 'dub' : null;
  /** O in Edit timing; Video edit keeps O for the Out point, as Resolve does, so there it is the button and the menu. */
  const swapKey = compactVideo ? undefined : 'O';
  /** Use original (Mock A, 2026-12-18): the picked line plays the original where it is; on its clip, back to the dub. */
  const swapButton = (
    <ToolButton
      label={swapTo === 'dub' ? 'Use dub' : 'Use original'}
      shortcut={swapKey}
      hint={
        swapTo === 'dub'
          ? 'The line plays its dub again, as it was. The clip of the original goes.'
          : `The picked line of the dub plays the original voice where it was said, as a clip you can trim. Its dub take is kept, muted; ${swapKey ? 'O again' : 'this button again'} brings it back.`
      }
      pressed={false}
      disabled={!swapTo}
      onClick={swapOriginal}
    >
      <ArrowLeftRight className="w-4 h-4" />
    </ToolButton>
  );

  const hasCopiedSound = () => {
    const copied = copiedNow();
    return copied !== null && copied.kind !== 'picture';
  };
  const copiedOf = (list: Chunk[]): CopiedPart[] =>
    list.map((c) => {
      const audioOf = committed[c.key]?.audio;
      const track = audioOf && trackById.get(audioOf.track);
      return { key: c.key, part: c.part, ...(isClip(c.key) && { clip: { ...(audioOf && { audio: audioOf }) } }), ...(track && { track }) };
    });
  /** A stretch of the original as a file of its own, read now: its project may be closed when it is pasted. */
  const readStretch = async (from: number, to: number): Promise<CopiedStretch> => {
    if (!sourceBuffer) throw new Error('The original is still being read.');
    const sound = await readRange(sourceBuffer, from, to);
    return {
      blob: floatWav(Array.from({ length: sound.numberOfChannels }, (_, ch) => sound.getChannelData(ch)), sound.sampleRate),
      duration: sound.duration,
      sampleRate: sound.sampleRate,
      channels: sound.numberOfChannels,
    };
  };
  const copySound = (list: Chunk[], cut = false) => {
    const items = copiedOf(list);
    const originals = items.filter((item) => isOriginalClip(item.key));
    setCopied({
      kind: 'sound',
      from: copyDesk?.from() ?? null,
      items,
      ...(cut && { cut }),
      ...(originals.length > 0 && {
        stretches: Promise.all(originals.map(async ({ part }) => [part.id, await readStretch(part.from, part.to).catch(() => null)] as const)).then((all) => Object.fromEntries(all.flatMap(([id, s]) => (s ? [[id, s]] : [])))),
      }),
    });
  };
  const copyPick = () => {
    if (!pick) return false;
    const stretch = readStretch(pick.from, pick.to);
    // Said when it is pasted, if it could not be read.
    stretch.catch(() => undefined);
    setCopied({ kind: 'original', from: copyDesk?.from() ?? null, start: pick.from, end: pick.to, stretch });
    say(`Copied ${(pick.to - pick.from).toFixed(2)} s of the original. Ctrl + V puts it on the dub at the playhead.`);
    return true;
  };

  /*
   * Copy, paste and duplicate, as in DaVinci Resolve and REAPER: Ctrl + C
   * copies the picked lines and clips, Ctrl + V puts them at the playhead
   * (the first of them there, the rest as far after it as they were), and
   * Ctrl + D puts a copy right after them. A pasted line is a copy of it, as
   * an Alt + drag makes: it plays where it is put, and the line is still
   * measured where its own parts are. Nothing makes room for a copy: where
   * it plays over another line both are heard, and the overlap is drawn.
   */
  const copyParts = () => {
    if (group.length === 0) return false;
    copySound(group);
    say(`Copied ${groupName(group)}. Ctrl + V puts ${group.length === 1 ? 'it' : 'them'} at the playhead, in this project or another; Ctrl + D right after.`);
    return true;
  };
  /** Ctrl + X: the picked lines and clips go, and Ctrl + V puts them at the playhead. Pasted the first time they are the lines themselves, not copies. */
  const cutParts = () => {
    if (group.length === 0) return false;
    const what = groupName(group);
    const several = group.length > 1;
    copySound(group, true);
    act.remove();
    say(`Cut ${what}. Ctrl + V puts ${several ? 'them' : 'it'} at the playhead; Undo brings ${several ? 'them' : 'it'} back.`);
    return true;
  };
  /** Copies of `items` with their first at `at`, the rest as far after it as they were; those whose line or clip is gone are left out. */
  const placeCopies = (items: CopiedPart[], at: number, label: string, cut = false) => {
    const lineByKey = new Map(lines.map((line) => [line.key, line]));
    // A clip taken off since can be made again from its file, as long as that is here; its track is made again too, on a timeline that has none.
    const makes = ({ key, clip, track }: CopiedPart) => Boolean(clip) && (isOriginalClip(key) || Boolean(clip!.audio && trackFiles[clip!.audio.file] && (trackById.has(clip!.audio.track) || track)));
    const usable = items.filter((item) => lineByKey.has(item.key) || makes(item));
    if (usable.length === 0) return say(items.length > 0 ? 'What was copied is no longer on the timeline.' : 'Pick a line or a clip, then Ctrl + C.');
    const lockedLane = usable.map(({ key, clip }) => lockKeyOf(isAudioClip(key) ? trackLane((committed[key]?.audio ?? clip!.audio!).track) : '')).find((key) => lockSet.has(key));
    if (lockedLane) return sayLocked(lockedLane);
    const first = Math.min(...usable.map((item) => item.part.start));
    const shift = Math.max(0, at) - first;
    let next = committed;
    let list = tracks;
    const ids: string[] = [];
    for (const { key, part, clip, track } of usable) {
      if (track && !next[key] && !list.some((t) => t.id === track.id)) list = [...list, track];
      const line = lineByKey.get(key);
      if (!next[key] && clip) next = { ...next, [key]: { ...clip, parts: [], locked: true } };
      const there = line && !clip ? partsOf(next, line, rate) : next[key]?.parts ?? [];
      // Cut and not back yet: the line itself goes there. Pasted again, or copied, it is a copy.
      const itself = cut && !there.some((p) => p.id === part.id);
      const placed: SyncEditPart = { ...part, start: Math.max(0, part.start + shift), ...(!itself && { id: newPartId(key), copy: true }) };
      next = withParts(next, key, [...there, placed]);
      ids.push(placed.id);
    }
    const what = usable.length === 1 ? (isClip(usable[0].key) ? 'a clip' : 'a line') : `${usable.length} parts`;
    commit(next, `${label} ${what} at ${formatTime(Math.max(0, at))}`, list === tracks ? undefined : list);
    setSelectedIds(ids);
    say(`${label === 'Paste' ? 'Pasted' : 'Duplicated'} ${what} at ${formatTime(Math.max(0, at))}. Drag to move ${ids.length === 1 ? 'it' : 'them'}; Del takes ${ids.length === 1 ? 'it' : 'them'} off.`);
  };
  const copy = () => (lastPicked.current === 'original' && pick ? copyPick() : copyParts() || copyPick());
  const paste = () => {
    const copied = copiedNow();
    if (copied?.kind === 'picture' && !videoBridge) return say('Clips and texts were copied: paste them in Video edit.');
    if (!copied || copied.kind === 'picture') return say('Pick lines or clips (or drag across the original), then Ctrl + C to copy.');
    if (copyDesk && fromElsewhere(copied, copyDesk.project)) {
      void copyDesk.paste(copied, getLiveTime?.() ?? currentTime).then((made) => {
        if (!made) return;
        say(made.note);
        pickWhenHere.current = made.parts;
        setPasted((n) => n + 1);
      });
      return;
    }
    if (copied.kind === 'sound') return placeCopies(copied.items, currentTime, 'Paste', copied.cut);
    const place = placeOriginal(currentTime, copied.end - copied.start);
    putOriginal(copied.start, place.length, place.start, place.over);
  };
  const duplicate = () => {
    if (group.length === 0) return say('Pick a line or a clip to duplicate it.');
    placeCopies(
      copiedOf(group),
      Math.max(...group.map((c) => partEnd(c.part))),
      'Duplicate'
    );
  };

  /**
   * Where a stretch carried from the original lands. Its own time in the
   * original wins first, within twice the snap reach, so dragging it straight
   * down puts it exactly where it was said even if the hand drifts a little;
   * else an edge or the playhead, as a move does.
   */
  const carryAt = (clientX: number, length: number, grab: number) => {
    const raw = timeAt(clientX) - grab;
    const home = pick?.from;
    const width = laneRef.current?.getBoundingClientRect().width || 1;
    if (snap && home !== undefined && Math.abs(raw - home) <= ((2 * SNAP_PX) / width) * windowSeconds) {
      return { start: home, snapped: { delta: home - raw, at: home, label: 'its place in the original' } };
    }
    const hit = snapNear(
      [
        { t: raw, kinds: ['edge', 'playhead'] },
        { t: raw + length, kinds: ['edge', 'playhead'] },
      ],
      new Set()
    );
    return { start: raw + (hit?.delta ?? 0), snapped: hit };
  };
  const overDub = (clientY: number) => {
    const box = laneRef.current?.getBoundingClientRect();
    return Boolean(box && clientY >= box.top && clientY <= box.bottom);
  };

  const onOriginalPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    rootRef.current?.focus({ preventScroll: true });
    const t = clamp(timeAt(e.clientX), 0, originalEnd);
    const onPick = pick && t >= pick.from && t <= pick.to;
    originalDrag.current = { kind: onPick ? 'carry' : 'pick', t0: t, at: timeAt(e.clientX), grab: onPick && pick ? t - pick.from : 0, moved: false };
    capture(e);
  };
  const onOriginalPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = originalDrag.current;
    if (!d) return;
    const width = laneRef.current?.getBoundingClientRect().width || 1;
    const t = clamp(timeAt(e.clientX), 0, originalEnd);
    if (!d.moved && (Math.abs(t - d.t0) / windowSeconds) * width < 4 && !(d.kind === 'carry' && overDub(e.clientY))) return;
    // What is picked is one thing: with a line left picked too, Delete took that line and left the stretch (2026-12-27).
    if (!d.moved && d.kind === 'pick') setSelectedIds([]);
    d.moved = true;
    if (d.kind === 'pick') {
      setPick({ from: Math.min(d.t0, t), to: Math.max(d.t0, t) });
      return;
    }
    if (!pick) return;
    const length = pick.to - pick.from;
    const laneBox = laneRef.current!.getBoundingClientRect();
    const hudX = clamp(e.clientX - laneBox.left + 12, 0, Math.max(0, laneBox.width - 260));
    if (!overDub(e.clientY)) {
      setCarry(null);
      setSnapLine(null);
      setHud({ x: hudX, text: `${length.toFixed(2)} s of the original · drop it on the dub lane` });
      return;
    }
    const { start, snapped } = carryAt(e.clientX, length, d.grab);
    const place = placeOriginal(start, length);
    setCarry({ start: place.start, length: place.length, home: Math.abs(place.start - pick.from) < 1e-6 });
    setSnapLine(snapped ? snapped.at : null);
    setHud({
      x: hudX,
      text: `drop at ${formatTime(place.start)} · ${length.toFixed(2)} s${snapped ? ` · snap: ${snapped.label}` : ''}${
        place.over.length > 0 ? ` · plays over ${place.over.join(', ')}` : ''
      }`,
    });
  };
  const onOriginalPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = originalDrag.current;
    originalDrag.current = null;
    setCarry(null);
    setHud(null);
    setSnapLine(null);
    if (!d) return;
    if (!d.moved) {
      // A click seeks, and lets go of the picked stretch (inside it too: carrying it needs a drag) and of the picked lines (Ctrl keeps them), as in Resolve and REAPER.
      setPick(null);
      if (!e.ctrlKey && !e.metaKey) setSelectedIds([]);
      zoom.setFollow(true);
      onSeek(clamp(d.at, zoom.start, zoom.extent));
      return;
    }
    if (d.kind !== 'carry' || !pick || !overDub(e.clientY)) return;
    const length = pick.to - pick.from;
    // `d`, not originalDrag.current: that is already let go of here, and without the grab the stretch landed where the pointer was, not where it was held.
    const place = placeOriginal(carryAt(e.clientX, length, d.grab).start, length);
    putOriginal(pick.from, place.length, place.start, place.over);
  };
  /**
   * A click on blank space round the tracks (under the last track, the Sync links row) lets go of the
   * picked lines, as in Resolve and REAPER; Ctrl keeps them. `own` = only a click on the element itself.
   */
  const unpickOnBlank = (own: boolean) => (e: React.PointerEvent) => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || (own && e.target !== e.currentTarget)) return;
    // A press on the element's own scroll bar is a scroll, not a click on blank space.
    const el = e.currentTarget as HTMLElement;
    const box = el.getBoundingClientRect();
    if (e.clientX - box.left > el.clientLeft + el.clientWidth || e.clientY - box.top > el.clientTop + el.clientHeight) return;
    setSelectedIds([]);
    setPick(null);
  };
  const onOriginalPointerCancel = () => {
    originalDrag.current = null;
    setCarry(null);
    setHud(null);
    setSnapLine(null);
  };

  // ---- Keys ----

  const rootRef = useRef<HTMLDivElement>(null);

  /*
   * Back to where the user was listening (Mock 1, 2026-12-27): on a long track
   * a wrong key or click takes the playhead away, and the place is gone.
   */
  const playedState = usePlayedState(played);
  const saidLines = useMemo(() => chunks.filter((c) => !c.file && (!c.original || c.standsFor)).map((c) => ({ key: c.key, start: c.part.start, line: c.standsFor ?? c.key })), [chunks]);
  const landsAt = (place: PlayedPlace) => landingOf(place, saidLines, zoom.start);
  const wordsOf = (place: PlayedPlace) => {
    const line = lineSaidAt(saidLines, place.t);
    const n = line ? unitIndexByKey.get(line.line) : undefined;
    return n === undefined ? '' : `${n + 1} · ${unitByKey.get(line!.line)?.text ?? ''}`;
  };
  const goPlayed = (way: 'back' | 'forward' | number) => {
    zoom.setFollow(true);
    setPlacesOpen(false);
    if (!played?.go(way, landsAt)) say(way === 'forward' ? 'Nowhere to go forward to: Alt + → undoes Alt + ←.' : 'Nowhere to go back to yet: the places you listen at are kept here.');
  };
  const [placesOpen, setPlacesOpen] = useState(false);
  const backBox = useRef<HTMLSpanElement>(null);
  const backTo = playedState.last ? landsAt(playedState.last) : null;
  const timeOfPlace = (place: PlayedPlace) => landsAt(place) + zoom.lead;
  const placesHere = playedState.places.length > 0;
  /** ← and ▾ beside the Edit tools, plain icons as they are (user, 2026-12-27: no label, nothing over the ruler); the tip says where to. */
  const backControl = played && (
    <span
      ref={backBox}
      className="flex items-center"
      onContextMenu={(e) => {
        e.preventDefault();
        if (placesHere) setPlacesOpen((open) => !open);
      }}
    >
      <ToolButton
        label={playedState.last ? `Back to ${placeClock(timeOfPlace(playedState.last))}` : 'Back to where you listened'}
        shortcut="Alt + ←"
        hint={playedState.last ? wordsOf(playedState.last) : 'Nowhere to go back to yet: the places you listen at are kept here.'}
        disabled={!playedState.last}
        onClick={() => goPlayed('back')}
      >
        <ArrowLeft className="w-4 h-4" />
      </ToolButton>
      <button
        type="button"
        onClick={() => setPlacesOpen((open) => !open)}
        disabled={!placesHere}
        aria-expanded={placesOpen}
        title="The places you listened at"
        aria-label="The places you listened at"
        className="h-8 w-[18px] min-w-0! rounded-lg grid place-items-center text-slate-400 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-35 cursor-default"
      >
        <ChevronDown className="w-3 h-3" />
      </button>
    </span>
  );

  /**
   * Home and End put the playhead at the start and the end, and Shift + Z shows
   * the whole track and, pressed again, the zoom it left, as in DaVinci Resolve: wherever focus is while the editor
   * is open, but not while typing or with a dialog open.
   */
  const globalKeys = useRef<(e: KeyboardEvent) => void>(() => {});
  globalKeys.current = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey) return;
    // Alt + ← and →, as a browser's Back and Forward (which they must not be here): where the user was listening.
    const travel = played && e.altKey && !e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight');
    const lines = e.altKey && !e.shiftKey && e.code === 'KeyV';
    if (e.altKey && !travel && !lines) return;
    const target = e.target as HTMLElement | null;
    // A fader just moved still has the focus: a slider has no use for Alt + V.
    if (target?.closest?.(lines ? 'input:not([type="range"]), textarea, select, [contenteditable="true"]' : 'input, textarea, select, [contenteditable="true"]')) return;
    // A window over the timeline takes the keys, unless the timeline is inside it (Video edit).
    if (document.querySelector('.ms-root')) return; // Motion, over Video edit: its keys are its own.
    const modal = document.querySelector('[role="dialog"][aria-modal="true"]');
    if (modal && !(rootRef.current && modal.contains(rootRef.current))) return;
    const jumpTo = (time: number) => {
      zoom.setFollow(true);
      onSeek(time);
    };
    if (travel) goPlayed(e.key === 'ArrowLeft' ? 'back' : 'forward');
    else if (lines) toggleLines();
    else if (e.key === 'Home') jumpTo(zoom.start);
    else if (e.key === 'End') jumpTo(mediaEnd);
    else if (e.shiftKey && e.key.toLowerCase() === 'z') zoom.toggleFit();
    else if (e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') setScrubSound(!scrubSoundOn());
    // Resolve's marker keys: Shift + M a marker at the playhead (on one, its dialog), Shift + ↑ ↓ the one before, after.
    else if (onMarkersChange && e.shiftKey && e.key.toLowerCase() === 'm') addMarker();
    else if (onMarkersChange && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      const next = markerBeside(markers, getLiveTime?.() ?? currentTime, e.key === 'ArrowDown' ? 1 : -1);
      if (next) jumpTo(next.time);
      else say(markers.length ? `No marker ${e.key === 'ArrowDown' ? 'after' : 'before'} the playhead.` : 'No markers yet: Shift + M puts one at the playhead.');
    }
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const listener = (e: KeyboardEvent) => globalKeys.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
  /** Shift + [ or ]: the picked parts the playhead is in start or end there; what they play is not moved. */
  const trimAtPlayhead = (edge: 'start' | 'end') => {
    const at = getLiveTime?.() ?? currentTime;
    const inside = group.filter((c) => at - c.part.start >= MIN_PART_SECONDS && partEnd(c.part) - at >= MIN_PART_SECONDS);
    if (group.length === 0) return say('Pick a line first, then put the playhead where it should start or end.');
    if (inside.length === 0) return say('Put the playhead inside the picked line.');
    const lockedOne = inside.find((c) => (c.file ? lockedLanes?.includes(c.lane) : dubLocked));
    if (lockedOne) return sayLocked(lockedOne.file ? lockedOne.lane : DUB_LOCK);
    let next = committed;
    for (const chunk of inside) {
      const line = lines.find((l) => l.key === chunk.key);
      if (!line) continue;
      const moment = chunk.part.from + (at - chunk.part.start) * chunk.part.rate;
      next = withParts(next, chunk.key, partsOf(next, line, rate).map((p) => (p.id !== chunk.part.id ? p : edge === 'start' ? { ...p, start: at, from: moment, fadeIn: 0 } : { ...p, to: moment, fadeOut: 0 })));
    }
    commit(next, `Trim the ${edge} of ${groupName(inside)} to the playhead`);
  };
  /** The line or sound the edge is on is still the one picked, and alone. */
  const edgeIsPicked = (left: string | null, right: string | null) => selectedIds.length === 1 && selected !== null && (selected === left || selected === right);
  /** The edge or cut picked on the lines and sounds, where its parts are still as it was picked. */
  const edgeNow = useEdgePick('dub', {
    step: ({ left, right }, frames) => {
      const chunk = chunkOf(left ?? right);
      if (!chunk || !edgeIsPicked(left, right) || drag.current || lockedParts.has(chunk.part.id)) return false;
      const by = frames / timecodeFps();
      const parts = partsOf(committed, lineOf(chunk), rate);
      const how = `a frame ${frames < 0 ? 'earlier' : 'later'}`.replace('a frame', Math.abs(frames) === 1 ? 'a frame' : `${Math.abs(frames)} frames`);
      if (left && right) {
        const moved = moveCut(parts, left, partEnd(chunk.part) + by);
        if (!moved) return false;
        commit(withParts(committed, chunk.key, moved.parts), moved.gone ? `Take the cut out of line ${chunk.label}` : `Move the cut of line ${chunk.label} ${how}`);
        setSelected(moved.left ?? moved.right);
        // At an end of the line no cut is left to pick; the key was still the cut's, and nobody else's.
        pickEdge(moved.gone ? null : { owner: 'dub', left: moved.left, right: moved.right });
        return true;
      }
      const side = left ? 'end' : 'start';
      const from = left ? partEnd(chunk.part) : chunk.part.start;
      const beside = partsBeside(parts, chunk.part);
      const own = new Set([...beside.before, ...beside.after].map((p) => p.id));
      const pulled = pullEdge(parts, chunk.part.id, side, from + by, { ...roomOf(chunk.part.id, chunks, own), seconds: lineSeconds(chunk) });
      if (!pulled || Math.abs(pulled.at - from) < 1e-6) {
        say(`The ${side} cannot go further that way.`);
        return true;
      }
      commit(withParts(committed, chunk.key, pulled.parts), `Trim the ${side} of line ${chunk.label} ${how}`);
      if (pulled.id && pulled.id !== chunk.part.id) setSelected(pulled.id);
      pickEdge({ owner: 'dub', left: left ? pulled.id : null, right: left ? null : pulled.id });
      return true;
    },
    join: ({ left, right }) => {
      const [a, b] = [chunkOf(left), chunkOf(right)];
      if (!a || !b || !edgeIsPicked(left, right) || drag.current || lockedParts.has(a.part.id) || lockedParts.has(b.part.id) || !meetAtCut(a.part, b.part)) return false;
      const moved = moveCut(partsOf(committed, lineOf(a), rate), a.part.id, partEnd(b.part));
      if (!moved) return false;
      commit(withParts(committed, a.key, moved.parts), `Take the cut out of line ${a.label}`);
      // Nothing stays picked: a second Delete would take the whole line.
      setSelected(null);
      pickEdge(null);
      say('The cut is gone: one part again. Undo brings it back.');
      return true;
    },
  });
  const edge = (() => {
    if (!edgeNow || !edgeIsPicked(edgeNow.left, edgeNow.right)) return null;
    const [a, b] = [chunkOf(edgeNow.left), chunkOf(edgeNow.right)];
    if (edgeNow.left && edgeNow.right) return a && b && meetAtCut(a.part, b.part) ? edgeNow : null;
    return a || b ? edgeNow : null;
  })();
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return;
    const key = e.key;
    const lower = key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    let done = true;
    if (!drag.current && edgeKey(e)) {
      // , . and Delete were the picked edge's.
    } else if (key === 'Escape' && cancelDrag()) {
      // The drag is over; the lines are back.
    } else if (tighten && !mod && (key === 'Enter' || key === 'Escape')) (key === 'Enter' ? applyTighten : closeTighten)();
    else if (mod && lower === 'c') done = copy();
    else if (mod && !e.shiftKey && !e.altKey && lower === 'x') done = cutParts();
    else if (mod && lower === 'v') paste();
    else if (mod && lower === 'd') duplicate();
    else if (mod && lower === 'z') (e.shiftKey ? act.redo : act.undo)();
    else if (mod && lower === 'y') act.redo();
    else if (mod && lower === 'a') act.selectAll();
    else if (mod && !e.shiftKey && !e.altKey && lower === 't' && current?.file) done = crossfadeAudio();
    else if (key === 'ContextMenu' || (key === 'F10' && e.shiftKey)) openMenuOnCurrent();
    else if (mod || e.altKey) done = false;
    else if (key === 'F2') {
      if (current && group.length === 1) openProps(current.part.id);
      else say(current ? 'Pick one line to set its start, speed, gain and fades.' : 'Pick a line first.');
    } else if (e.shiftKey && (e.code === 'BracketLeft' || e.code === 'BracketRight')) trimAtPlayhead(e.code === 'BracketLeft' ? 'start' : 'end');
    else if (key === '?') setShowHelp(true);
    else if (e.shiftKey && lower === 's') setScrubSound(!scrubSoundOn());
    else if (key === ',' || key === '<') act.nudge(e.shiftKey ? -0.1 : -0.01);
    else if (key === '.' || key === '>') act.nudge(e.shiftKey ? 0.1 : 0.01);
    else if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const list = chunksInSight();
      const index = current ? list.indexOf(current) : -1;
      const next = list[clamp(index + (key === 'ArrowRight' ? 1 : -1), 0, Math.max(0, list.length - 1))];
      if (next) {
        setSelected(next.part.id);
        zoom.setFollow(true);
        onSeek(next.part.start);
      }
    } else if (key === '/') {
      if (current) onPlayFrom(Math.max(0, current.part.start - 0.3));
    } else if (key === '=' || key === '+') zoom.zoomBy(0.5);
    else if (key === '-' || key === '_') zoom.zoomBy(2);
    else if (lower === 's') act.split();
    else if (lower === 'g') act.join();
    else if (lower === 'a') act.align();
    else if (lower === 'o') swapOriginal();
    else if (lower === 'm' && e.shiftKey) {
      if (onMarkersChange) addMarker();
      else done = false;
    } else if (lower === 'm') act.mute();
    else if (lower === 'l') act.lock();
    else if (lower === 'n') setSnap((v) => !v);
    else if (lower === 't' && onOpenTakes) openTakes();
    else if (lower === 'd') (tighten?.settings.silence === 'keep' ? closeTighten : openSplit)();
    else if (lower === 'q') (tighten?.settings.silence === 'remove' ? closeTighten : openTighten)();
    else if (key === 'Delete' || key === 'Backspace') act.remove(e.shiftKey);
    else if (key === 'Escape') {
      setSelected(null);
      setPick(null);
    }
    else if (lower === 'b') { alignmentRequest.current?.abort(); rangeDrag.current = null; setAligningRange(false); setTakeRange(null); setRangeWords(null); setRangeTool(false); setBlade((v) => !v); }
    else done = false;
    if (done) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  // ---- Drawing ----

  // `ahead` more is drawn past the right edge and `behind` before the left, for a wheel scroll to move into.
  const onScreen = (start: number, end: number) => end >= windowStart - behind - 1 && start <= windowStart + windowSeconds + ahead + 1;
  const visible = chunks.filter((c) => onScreen(c.part.start, partEnd(c.part)));
  /**
   * Zoomed in, the stretch of a long part worth drawing, in its own played
   * seconds: the window, a window each side and what a glide draws ahead,
   * snapped to whole windows so it changes only as the view moves a window
   * on. Undefined when all of the part is that near.
   */
  const shownOf = (part: SyncEditPart) => {
    const length = partLength(part);
    const lo = windowStart - windowSeconds - part.start;
    const hi = windowStart + 2 * windowSeconds + ahead - part.start;
    if (lo <= 0 && hi >= length) return undefined;
    return { from: Math.max(0, Math.floor(lo / windowSeconds) * windowSeconds), to: Math.min(length, Math.ceil(hi / windowSeconds) * windowSeconds) };
  };
  /** What the lines being moved play over, as drawn now. */
  const draggedOver = drag.current?.zone === 'move' ? overlapsOf(new Set(drag.current.group.map((c) => c.part.id))) : [];
  /** A part's colour: its line's (or its speaker's, with Colour: Speaker); a clip of the original the Original lane's. */
  const laneHue = (chunk: Chunk) =>
    chunk.file && trackById.get(trackOfLane(chunk.lane) ?? '')?.tint ? trackById.get(trackOfLane(chunk.lane) ?? '')!.tint! : !clipsByLine ? DAVINCI_AUDIO : chunk.file ? FILE_HUE : chunk.original ? ORIGINAL_HUE : bySpeakerColour && speakerLanes ? speakerLanes.colors[chunk.lane] ?? hueOf(laneOfChunk(chunk)) : hueOf(chunk.unitIndex);
  /** The part of the dub playing most between two times. */
  const dubUnder = (start: number, end: number) => {
    let best: Chunk | undefined;
    let most = 0;
    for (const chunk of chunks) {
      if (chunk.original || chunk.file) continue;
      const over = Math.min(end, chunk.part.start + partLength(chunk.part)) - Math.max(start, chunk.part.start);
      if (over > most) {
        most = over;
        best = chunk;
      }
    }
    return best;
  };
  /** A caption's colour: the dub line playing most under it, so a caption and its line read as one. */
  const dubHueAt = (start: number, end: number) => {
    const under = clipsByLine ? dubUnder(start, end) : undefined;
    return under && laneHue(under);
  };
  /** The dub's quiet colour from afar: DaVinci's green with Clip colours so set, a speaker's own with Colour: Speaker. */
  const dubTone = !clipsByLine ? GREEN_TONE : TRACK_TONES.dub;
  const laneFar: LaneClock['far'] = {
    view: farView,
    tone: dubTone,
    under: (start, end) => {
      const chunk = dubUnder(start, end);
      return chunk && { line: chunk.unitIndex, hue: clipsByLine ? laneHue(chunk) : undefined };
    },
  };
  /** From afar: each lane's lines, for PassageLane. */
  const farParts = useMemo(() => {
    const out = new Map<number, PassagePart[]>();
    if (!farView.far) return out;
    chunks.forEach((chunk, k) => {
      if (chunk.file) return;
      const { part } = chunk;
      const bySpeaker = bySpeakerColour && speakerLanes && !chunk.original ? speakerLanes.colors[chunk.lane] : undefined;
      const n = laneOfChunk(chunk);
      if (!out.has(n)) out.set(n, []);
      out.get(n)!.push({
        from: part.start,
        to: partEnd(part),
        line: chunk.original ? -1 - k : chunk.unitIndex,
        hue: clipsByLine && !bySpeaker ? laneHue(chunk) : null,
        tone: !clipsByLine ? undefined : chunk.original ? TRACK_TONES.original : bySpeaker ? clipColoursOf(bySpeaker) : undefined,
        faint: part.muted,
        sound: { data: chunk.original ? sourcePeaks : bankPeaks, at: (chunk.original ? 0 : lineOf(chunk).bankStart / rate) + part.from, rate: part.rate, gain: levelAt(part) },
      });
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [farView.far, chunks, laneIndex, clipsByLine, bySpeakerColour, speakerLanes?.colors, sourcePeaks, bankPeaks, rate]);
  const hoverOnFile = Boolean(hover && chunkOf(hover.id)?.file);
  /** Coloured by line with several speakers: who reads the part, as a small square on it. */
  const speakerMark = (chunk: Chunk) => (speakerLanes && !bySpeakerColour && clipsByLine && !chunk.original && !chunk.file ? speakerLanes.colors[chunk.lane] : undefined);
  /** ⋯'s Clip colours: DaVinci green or By line, in Video edit and Edit timing alike. */
  const clipColourItems = (close: () => void) => (
    <>
      <button type="button" role="menuitemcheckbox" aria-checked={linesOn} onClick={() => { close(); toggleLines(); }} title="A line over each sound track: press it to put a point there, and drag it up or down" className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800 cursor-default">
        <Spline className="w-3.5 h-3.5 text-slate-400" /> <span className="flex-1">Track volume lines</span>
        {linesOn ? <Check className="w-3.5 h-3.5 text-indigo-300" /> : <kbd className="text-[10px] text-slate-400">Alt V</kbd>}
      </button>
      <div aria-hidden="true" className="my-1 border-t border-edge" />
      <div className="px-2 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Clip colours</div>
      {([[true, 'By line', 'A colour per line, the same in the Original and the dub'], [false, 'DaVinci green', 'Every sound clip green, as in DaVinci']] as const).map(([byLine, label, hint]) => (
        <button key={label} type="button" role="menuitemradio" aria-checked={clipsByLine === byLine} title={hint} onClick={() => { close(); setTimelineView((previous) => ({ ...previous, clipLines: byLine })); }} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800 cursor-default">
          <span className="w-3.5 h-3.5 rounded-sm shrink-0" style={{ background: byLine ? `linear-gradient(90deg, ${LINE_HUES.join(', ')})` : DAVINCI_AUDIO }} />
          <span className="flex-1">{label}</span>
          {clipsByLine === byLine && <Check className="w-3.5 h-3.5 text-violet-300" />}
        </button>
      ))}
    </>
  );
  /** Colour: Line | Speaker, on the dub's head with several speakers. */
  const dubColourSwitch = (
    <span data-colour-switch className="flex items-center gap-1.5 text-[10px] text-slate-500">
      Colour
      <span className="inline-flex rounded border border-edge overflow-hidden">
        {([['line', 'Line', 'Each line in its colour, as the Original above; a small square says who reads it'], ['speaker', 'Speaker', 'Each speaker in their colour']] as const).map(([value, label, hint], i) => (
          <button
            key={value}
            type="button"
            aria-pressed={dubColour === value}
            title={hint}
            onClick={() => pickDubColour(value)}
            className={`px-1.5 leading-[16px] cursor-default ${i ? 'border-l border-edge' : ''} ${dubColour === value ? 'bg-slate-700 text-slate-100' : 'hover:bg-slate-800 hover:text-slate-200'}`}
          >
            {label}
          </button>
        ))}
      </span>
    </span>
  );
  /** Lanes the listener does not hear now: muted, or left out by another lane's solo. */
  const silencedLanes = useMemo(() => {
    // As in a DAW: a solo anywhere, on a speaker or a track, leaves out every lane that isn't soloed.
    const monitor = audio?.monitor ?? {};
    const speakers = speakerLanes ? speakerNames : [];
    const speakerSoloed = speakers.some((name) => speakerLanes?.monitor[name]?.solo);
    const trackSoloed = tracks.some((track) => monitor[track.id]?.solo);
    const out = new Set<string>();
    if (speakerLanes) silencedSpeakers(speakers, speakerLanes.monitor, trackSoloed).forEach((name) => out.add(name));
    // The clips of the original, and with one speaker the dub's lane, have no solo of their own.
    if (speakerSoloed || trackSoloed) out.add(speakerLanes ? ORIGINAL_SPEAKER : '');
    silencedSpeakers(tracks.map((track) => track.id), monitor, speakerSoloed).forEach((id) => out.add(trackLane(id)));
    return out;
  }, [speakerLanes, speakerNames, tracks, audio?.monitor]);
  // The page's list of lines asks for one: it is picked (unless locked), gone to, and the keys are the timeline's.
  const askedFor = useRef(pickRequest?.n ?? 0);
  useEffect(() => {
    if (!pickRequest || pickRequest.n === askedFor.current) return;
    askedFor.current = pickRequest.n;
    const chunk = chunks.find((c) => c.key === pickRequest.key || c.standsFor === pickRequest.key);
    if (!chunk) return;
    setSelected(chunk.part.id);
    zoom.setFollow(true);
    if (pickRequest.play) onPlayFrom(chunk.part.start);
    else onSeek(chunk.part.start);
    rootRef.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickRequest]);
  /**
   * How loud what is on a lane is at the playhead, 0 to 1, from the waves drawn: for the Mixer's meters of a speaker
   * or a track, which have no reading of their own in the player. Its level and its clips' gain and fades count.
   */
  const laneLevel = useRef<(lane: string, gain: number) => number>(() => 0);
  laneLevel.current = (lane, gain) => {
    const t = getLiveTime?.() ?? currentTime;
    let level = 0;
    for (const chunk of chunks) {
      const { part } = chunk;
      if (part.start > t) break;
      const end = partEnd(part);
      if (chunk.lane !== lane || part.muted || end <= t) continue;
      const line = chunk.original ? null : lineOf(chunk);
      const data = chunk.file ? filePeaks[chunk.file.id] : chunk.original ? sourcePeaks : bankPeaks;
      const blocks = data?.levels[0];
      if (!data || !blocks) continue;
      const at = part.from + (t - part.start) * part.rate;
      const first = Math.floor((((line && !chunk.file ? line.bankStart / rate : 0) + at) * data.rate) / blocks.size);
      const last = first + Math.max(1, Math.ceil((0.02 * data.rate) / blocks.size));
      let peak = 0;
      for (let i = Math.max(0, first); i < last && i < blocks.max.length; i++) peak = Math.max(peak, blocks.max[i], -blocks.min[i]);
      const fade = Math.min(1, part.fadeIn > 0 ? (t - part.start) / part.fadeIn : 1, part.fadeOut > 0 ? (end - t) / part.fadeOut : 1);
      const lineGain = line && !chunk.file && Number.isFinite(line.gain) ? line.gain : 1;
      level = Math.max(level, (peak / 32768) * lineGain * fade * 10 ** ((part.gainDb + (part.vol?.length ? volumeDbAt(part.vol, at) : 0)) / 20));
    }
    return level * gain;
  };
  /** The Mixer's strips: the original, the dub, each speaker of several, each track of outside audio; the same levels as the heads'. */
  const mixStrips: MixStrip[] = mixer
    ? [
        { ...mixer.source, badge: 'SRC' },
        { ...mixer.synth, badge: showSpeakerOverview ? undefined : 'A1', name: showSpeakerOverview ? 'All' : mixer.synth.name },
        ...(speakerLanes
          ? speakerNames.map((name, k): MixStrip => {
              const own = speakerLanes.monitor[name] ?? { muted: false, solo: false };
              const db = speakerLanes.levels[name] ?? 0;
              return {
                key: `speaker:${name}`,
                badge: oneTrack ? undefined : `A${k + 1}`,
                name,
                color: speakerLanes.colors[name],
                db,
                min: MIN_SPEAKER_DB,
                max: MAX_SPEAKER_DB,
                hint: `${name}'s level in the dub, which the file is rendered with.`,
                muted: own.muted,
                soloed: own.solo,
                heard: !silencedLanes.has(name) && mixer.synth.heard,
                onDb: (next) => speakerLanes.onLevel(name, next),
                onMute: () => speakerLanes.onMonitor(name, { muted: !own.muted }),
                onSolo: () => speakerLanes.onMonitor(name, { solo: !own.solo }),
                getPeak: () => laneLevel.current(name, bank.speakerGains?.[name] ?? 1),
              };
            })
          : []),
        ...tracks.map((track, k): MixStrip => {
          const own = audio?.monitor[track.id] ?? { muted: false, solo: false };
          return {
            key: `track:${track.id}`,
            badge: `A${baseLanes.length + k + 1}`,
            name: track.name,
            color: track.tint ?? track.color,
            db: track.gainDb,
            min: MIN_SPEAKER_DB,
            max: MAX_SPEAKER_DB,
            hint: `${track.name}'s level, heard here and in the Dub + tracks file.`,
            muted: own.muted,
            soloed: own.solo,
            heard: !silencedLanes.has(trackLane(track.id)),
            onDb: (next) => setTrackLevel(track.id, next),
            onMute: () => audio?.onMonitor(track.id, { muted: !own.muted }),
            onSolo: () => audio?.onMonitor(track.id, { solo: !own.solo }),
            getPeak: () => laneLevel.current(trackLane(track.id), 10 ** ((track.gainDb + volumeDbAt(track.line, getLiveTime?.() ?? currentTime)) / 20)),
          };
        }),
      ]
    : [];
  const spoken = measured.units.filter((u) => u.placedStart !== null && onScreen(Math.min(u.srcStart, u.placedStart as number), Math.max(u.srcEnd, u.placedEnd as number)));
  const editedCount = Object.keys(committed).filter((key) => !isClip(key)).length;
  /** Overlaps between lines of the dub; clips on a track playing over each other are the user's to cross. */
  const dubOverlaps = overlaps.filter((o) => !o.a.file);
  /** Why a line is out of sync, said as the fix needs it: a start off the original's (Align), or an end running into the next line (Tighten). */
  const syncProblem = (unit: SyncUnitReport | undefined): { text: string; fix: 'align' | 'tighten' } | null => {
    if (!unit || unit.silent || unit.offset === null || unit.inSync) return null;
    if (Math.abs(unit.offset) > tolerance) return { text: `Starts ${Math.abs(unit.offset).toFixed(2)} s ${unit.offset > 0 ? 'late' : 'early'}`, fix: 'align' };
    if ((unit.overrun ?? 0) > tolerance) return { text: `Runs ${(unit.overrun ?? 0).toFixed(2)} s into the next line`, fix: 'tighten' };
    return { text: 'Out of sync', fix: 'align' };
  };
  /** The picked line's problem, when it is the only line picked. */
  const currentProblem = group.length === 1 && current && !current.original ? syncProblem(current.unit) : null;
  // Video edit: the picked line for its Inspector, and what its keys and Inspector do.
  const pickedForVideo: PickedDubLine | null = current
    ? {
        id: current.part.id,
        label: current.label,
        count: group.length,
        speaker: speakerLanes && !current.original ? current.lane || null : null,
        text: current.original ? '' : current.unit?.text ?? '',
        cueIds: current.original || current.file ? [] : (current.unit?.cueIds ?? []).map(String),
        clip: current.file ? current.file.name : current.original ? 'Original' : null,
        ...(current.file?.lineOf && { lineOf: current.file.lineOf }),
        start: current.part.start,
        end: partEnd(current.part),
        rate: current.part.rate,
        gainDb: current.part.gainDb,
        fadeIn: current.part.fadeIn,
        fadeOut: current.part.fadeOut,
        muted: current.part.muted,
        locked: !current.original && (committed[current.key]?.locked ?? false),
        problem: currentProblem?.text ?? null,
      }
    : null;
  const cardLineKey = group.length === 1 && current && !current.original && !current.file ? current.key : null;
  useEffect(() => {
    onPickLine?.(cardLineKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardLineKey]);
  useEffect(() => () => onPickLine?.(null), []); // eslint-disable-line react-hooks/exhaustive-deps
  const pickedForVideoKey = pickedForVideo ? JSON.stringify(pickedForVideo) : '';
  useEffect(() => {
    videoBridge?.onPicked(pickedForVideo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickedForVideoKey]);
  if (videoBridge) {
    videoBridge.actions.current = {
      addAudio: (file, at = currentTime) => addAudio([file], at, null),
      placeSound,
      dropSound,
      split: act.split,
      align: act.align,
      playFrom: () => {
        if (current) onPlayFrom(Math.max(0, current.part.start - 0.3));
      },
      reset: act.reset,
      join: act.join,
      mute: act.mute,
      lock: act.lock,
      remove: act.remove,
      retake: openTakes,
      set: (patch) => {
        if (patch.rate !== undefined) {
          if (group.length > 1) setGroupRate(patch.rate);
          else setField({ rate: patch.rate }, 'Set the speed of');
        }
        if (patch.gainDb !== undefined) {
          const gainDb = clamp(Math.round(patch.gainDb * 2) / 2, MIN_GAIN_DB, MAX_GAIN_DB);
          if (group.length > 1) setGroupField({ gainDb }, 'Set the gain of');
          else setField({ gainDb }, 'Set the gain of');
        }
        // Both fades in one step (the Inspector's ↺ sets both): two steps would each start from the same line.
        if (patch.fadeIn !== undefined || patch.fadeOut !== undefined)
          (group.length > 1 ? setGroupField : setField)(
            {
              ...(patch.fadeIn !== undefined && { fadeIn: Math.max(0, patch.fadeIn) }),
              ...(patch.fadeOut !== undefined && { fadeOut: Math.max(0, patch.fadeOut) }),
            },
            patch.fadeIn !== undefined && patch.fadeOut !== undefined ? 'Fades of' : patch.fadeIn !== undefined ? 'Fade in' : 'Fade out'
          );
      },
      unpick: () => setSelected(null),
      selectAll: () => act.selectAll(),
      allPicked: allLinesPicked,
      seenPicked: () => {
        const seen = chunksInSight();
        return seen.length > 0 && seen.every((c) => selectedSet.has(c.part.id));
      },
      showTracks: (keys) => tv && pickView(withSight(tv.value, viewTracks, keys)),
      beats: () => beats.marks,
      spans: () => chunks.filter((c) => !c.file && !c.part.muted).map((c) => ({ start: c.part.start, end: partEnd(c.part) })),
      leadDrag: startLeadDrag,
      linesUnder: (spans) => {
        const under = chunksUnder(spans);
        return under.length === 0 || dubLocked
          ? null
          : { spans: under.map((c) => ({ start: c.part.start, end: partEnd(c.part) })), goes: (by) => (Math.abs(by) < 0.0005 ? 0 : shiftedMany(committed, under, by, false, chunks).moved) };
      },
      shiftUnder: (spans, by, before) => {
        const under = chunksUnder(spans);
        if (under.length === 0 || dubLocked || Math.abs(by) < 0.0005) return false;
        const result = shiftedMany(committed, under, by, false, chunks);
        if (Math.abs(result.moved) < 0.0005) return false;
        before(result.moved);
        commit(result.edits, `Move ${groupName(under)} ${formatShift(result.moved)} with ${spans.length === 1 ? 'its caption' : 'their captions'}`);
        return true;
      },
      hasCopied: hasCopiedSound,
      paste,
      stretchPicked: () => pick !== null,
      headKey: takesHeadKey,
      soundsOf: (ids) =>
        Object.fromEntries(
          ids.flatMap((id) => {
            const edit = committed[videoInsertClipKey(id)];
            const track = trackById.get(edit?.audio?.track ?? '');
            return edit && track ? [[id, { edit, track }]] : [];
          })
        ),
      key: (e) => {
        if (e.defaultPrevented) return false;
        onKeyDown(e as unknown as React.KeyboardEvent<HTMLDivElement>);
        return e.defaultPrevented;
      },
    };
  }
  /** Edit timing (Mock B, 2026-12-19): the picked line of the dub and its stretch of the Original, outlined there. */
  const pickedPair = !compactVideo && group.length <= 1 && current && !current.original && !current.file && current.unit ? { chunk: current, unit: current.unit } : null;
  /** Its sync link, drawn across the seam when the dub's lanes sit right under the Original (no Sync links row, nothing between them). */
  const pickedLink = (() => {
    if (!pickedPair || showSyncLinks || showSpeakerOverview || midTracks.length > 0 || dubFolded) return null;
    const n = laneOfChunk(pickedPair.chunk);
    if (laneGroups[n] !== 'main') return null;
    const from = pickedPair.unit.srcStart;
    const to = pickedPair.chunk.part.start;
    if (!onScreen(Math.min(from, to), Math.max(from, to))) return null;
    return { from, to, height: 9 + laneTops[n] + 8 };
  })();
  /** The Original's lines as V1 still plays them: what was deleted of one is not drawn as sound that is there. */
  const originalClips = useMemo(() => {
    const heard = soundRuns(runs);
    return baseReport.units.flatMap((unit, n) =>
      unit.cutAway ? [] : playedOf(heard, unit.srcStart, unit.srcEnd).map(({ start, end }, k) => ({ key: `${unit.key}:${k}`, n, from: start, to: end, text: unit.sourceText?.trim() ?? '' }))
    );
  }, [baseReport, runs]);
  const originalSpans = useMemo(() => originalClips.map(({ n, from, to }) => ({ from, to, color: clipsByLine ? hueOf(n) : DAVINCI_AUDIO })), [originalClips, clipsByLine]);
  const originalParts = useMemo<PassagePart[]>(() => originalClips.map(({ n, from, to }) => ({ from, to, line: n, hue: clipsByLine ? hueOf(n) : null })), [originalClips, clipsByLine]);
  const statusColor = (chunk: Chunk) => (chunk.original ? laneHue(chunk) : landing(chunk.unit, tolerance).color);
  const overCut = blade && !rangeTool && (drag.current?.seam || hover?.zone === 'rollLeft' || hover?.zone === 'rollRight');
  const laneCursor = overCut ? ZONE_CURSOR.rollLeft : blade ? BLADE_CURSOR : rangeTool ? 'crosshair' : drag.current ? ZONE_CURSOR[drag.current.zone] : hover ? ZONE_CURSOR[hover.zone] : 'default';
  /** A cut being pointed at or rolled lights the edge across it too, so both parts read as one cut. */
  const seamLit = (() => {
    if (drag.current) return null;
    if (!hover || (hover.zone !== 'rollLeft' && hover.zone !== 'rollRight')) return null;
    const own = chunkOf(hover.id);
    const partner = own && seamPartner(own, hover.zone === 'rollLeft' ? 'left' : 'right');
    return partner ? { id: partner.part.id, zone: hover.zone === 'rollLeft' ? ('rollRight' as const) : ('rollLeft' as const) } : null;
  })();
  /** The edges lit green: those a drag holds, else the picked one. */
  const edgeLit = drag.current ? drag.current.held ?? null : edge;
  const lightOf = (id: string) => (edgeLit ? litSide({ owner: 'dub', ...edgeLit }, 'dub', id) : null);
  /** What a drag or the pointer does to a part's edge, lit on it. A cut or a trim that went on into another part lights that one. */
  const zoneOf = (id: string): Zone | null => {
    const d = drag.current;
    if (d?.held) {
      const roll = Boolean(d.seam);
      return id === d.held.left ? (roll ? 'rollRight' : 'trimRight') : id === d.held.right ? (roll ? 'rollLeft' : 'trimLeft') : null;
    }
    return hover?.id === id ? hover.zone : d?.chunk.part.id === id ? d.zone : seamLit?.id === id ? seamLit.zone : null;
  };
  const currentUnit = current ? unitByKey.get(current.key) : undefined;
  const currentLocked = current ? committed[current.key]?.locked ?? false : false;
  /** The picked line's start, speed, gain and fades: in a row on the line bar, or stacked in its properties. */
  const lineFields = (chunk: Chunk, stacked: boolean) => {
    const id = chunk.part.id;
    return (
      <>
        {/* Start only in the double-click properties, not on the picked-line row */}
        {stacked && <NumberField key={`start-${id}`} label="Start" unit="s" value={chunk.part.start} step={0.01} digits={3} width="4.25rem" stacked={stacked} autoFocus={stacked} onCommit={(v) => setField({ start: v }, 'Set the start of')} />}
        <NumberField key={`speed-${id}`} label="Speed" unit="%" value={chunk.part.rate * 100} step={1} digits={0} width="2.5rem" defaultValue={100} stacked={stacked} onCommit={(v) => setField({ rate: v / 100 }, 'Set the speed of')} />
        <NumberField key={`gain-${id}`} label="Gain" unit="dB" value={chunk.part.gainDb} step={0.5} digits={1} width="2.5rem" defaultValue={0} stacked={stacked} onCommit={(v) => setField({ gainDb: clamp(Math.round(v * 2) / 2, MIN_GAIN_DB, MAX_GAIN_DB) }, 'Set the gain of')} />
        <NumberField key={`in-${id}`} label="Fade in" unit="ms" value={chunk.part.fadeIn * 1000} step={10} digits={0} width="2.75rem" defaultValue={0} stacked={stacked} onCommit={(v) => setField({ fadeIn: Math.max(0, v) / 1000 }, 'Fade in')} />
        <NumberField key={`out-${id}`} label="Fade out" unit="ms" value={chunk.part.fadeOut * 1000} step={10} digits={0} width="2.75rem" defaultValue={0} stacked={stacked} onCommit={(v) => setField({ fadeOut: Math.max(0, v) / 1000 }, 'Fade out')} />
      </>
    );
  };
  /** Pointer handling, the same on every row of lanes: a drag can start on one row and carry a clip to another. */
  const rowHandlers = {
    onPointerDown: onLanePointerDown,
    onPointerMove: onLanePointerMove,
    onContextMenu: onLaneContextMenu,
    onDoubleClick: onLaneDoubleClick,
    onPointerLeave: () => {
      if (drag.current) return;
      // A hover waiting for the next frame would light the part again after the pointer left.
      if (!marquee.current && !rangeDrag.current) {
        if (moveFrame.current !== null) cancelAnimationFrame(moveFrame.current);
        moveFrame.current = null;
        pendingMove.current = null;
      }
      setHover(null);
      pointerTime.current = null;
    },
    onPointerUp: endDrag,
    onPointerCancel: () => {
      if (rangeDrag.current) {
        rangeDrag.current = null;
        setTakeRange(null);
      } else endDrag();
    },
  };
  /** The lanes of one row, top to bottom, as numbers. */
  const lanesOf = (group: LaneGroup) => laneNames.map((_, n) => n).filter((n) => laneGroups[n] === group);
  /** Whether a row is drawn: it has lanes, or a dragged track would land in it. */
  const rowShown = (group: LaneGroup) => group === 'main' || lanesOf(group).some((n) => soundShown(laneNames[n])) || trackDropLine?.group === group;
  /** The px top and height of lane `n` in its row, for a mark drawn over it. */
  const laneBox = (n: number, inset = 0) => ({ top: laneTops[n] + inset, height: laneHeights[n] - 2 * inset });

  /** A lane's name as the user knows it, for its height grip. */
  const laneLabel = (key: string) =>
    key.startsWith('x:')
      ? (extraLanes ?? []).find((lane) => extraHeightKey(lane.key) === key)?.label ?? 'Track'
      : key === SOURCE_ROW_KEY
      ? 'Original'
      : key === ''
      ? `${targetLanguage} dub`
      : key === ORIGINAL_SPEAKER
      ? 'Original clips'
      : isTrackLane(key)
      ? trackById.get(trackOfLane(key) ?? '')?.name ?? 'Track'
      : key;
  const tipText = (label: string, px: number, own: number) => `${label} · ${Math.abs(px - own) < 1 ? 'its own size' : `×${(px / own).toFixed(1)}`}`;
  const saveHeights = (next: Record<string, number>) => {
    setHeights(next);
    onTrackHeightsChange?.(next);
  };
  /*
   * Sizing tracks as DaVinci does, beside dragging an edge: Shift + wheel over
   * a track's head, and View options' sliders for every video or every audio
   * track at once (each by the same share of its own size). Shown at once,
   * kept with the project a moment after the last change.
   */
  const heightSave = useRef<number | null>(null);
  const wheelTipTimer = useRef<number | null>(null);
  const setHeightsSoon = (next: Record<string, number>) => {
    setHeights(next);
    heightsRef.current = next;
    if (heightSave.current) window.clearTimeout(heightSave.current);
    heightSave.current = window.setTimeout(() => {
      heightSave.current = null;
      onTrackHeightsChange?.(heightsRef.current);
    }, 400);
  };
  /** `keys` at `share` of their own size each; 1 puts them back to their own. */
  const sizeTracks = (keys: string[], share: number) => {
    const next = { ...heightsRef.current };
    for (const key of keys) {
      const own = ownHeight(key);
      const px = clampHeight(key, own * share);
      if (Math.abs(px - own) < 1) delete next[key];
      else next[key] = px;
    }
    setHeightsSoon(next);
  };
  const videoHeightKeys = (visibleExtraLanes ?? []).map((lane) => extraHeightKey(lane.key));
  const audioHeightKeys = [SOURCE_ROW_KEY, ...laneNames];
  /** How big a kind's tracks are now, against their own size: the first one's share. */
  const shareOf = (keys: string[]) => (keys.length ? heightOf(keys[0]) / ownHeight(keys[0]) : 1);
  /** Shift + wheel over a head: that track taller (wheel down) or shorter, as the heads' grips mark where each ends. */
  const wheelHeight = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!compactVideo || !e.shiftKey || heightDrag.current) return;
    const delta = e.deltaY || e.deltaX;
    if (!delta) return;
    // A picture, caption or text head holds its own grip; the sound's heads end where their grips sit.
    let ownGrip: HTMLElement | null = null;
    for (let el = e.target as HTMLElement | null; el && el !== e.currentTarget && !ownGrip; el = el.parentElement) ownGrip = el.querySelector<HTMLElement>(':scope > [data-height-key]');
    const grips = ownGrip ? [ownGrip] : [...e.currentTarget.querySelectorAll<HTMLElement>('[data-height-edge="bottom"]')];
    const below = ownGrip ? { key: ownGrip.dataset.heightKey ?? '' } : grips
      .map((grip) => ({ key: grip.dataset.heightKey ?? '', y: grip.getBoundingClientRect().top + grip.getBoundingClientRect().height / 2 }))
      .filter((g) => g.y >= e.clientY - 4)
      .sort((a, b) => a.y - b.y)[0];
    if (!below) return;
    // From the newest height, not this draw's: wheel steps can come faster than the timeline draws.
    const px = clampHeight(below.key, clampHeight(below.key, heightsRef.current[below.key] ?? fittedHeight(below.key)) + (delta > 0 ? 8 : -8));
    const own = ownHeight(below.key);
    const { [below.key]: _was, ...rest } = heightsRef.current;
    setHeightsSoon(Math.abs(px - own) < 1 ? rest : { ...rest, [below.key]: px });
    setHeightTip({ x: e.clientX, y: e.clientY, text: tipText(laneLabel(below.key), px, own) });
    if (wheelTipTimer.current) window.clearTimeout(wheelTipTimer.current);
    wheelTipTimer.current = window.setTimeout(() => setHeightTip(null), 700);
  };
  /** The grip under track `key`, at `top` px in its row or header column. */
  const heightGrip = (key: string, top: number, inside = false, atTop = false) => (
    <HeightGrip
      key={`grip:${key}`}
      heightKey={key}
      top={top}
      inside={inside}
      atTop={atTop}
      label={laneLabel(key)}
      lit={gripLit === key}
      onHover={(on) => {
        if (!heightDrag.current) setGripLit(on ? key : null);
      }}
      onPress={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const label = laneLabel(key);
        heightDrag.current = { key, label, own: fittedHeight(key), y: e.clientY, from: heightOf(key), up: atTop };
        setGripLit(key);
        setHeightTip({ x: e.clientX, y: e.clientY, text: tipText(label, heightOf(key), fittedHeight(key)) });
      }}
      onMove={(e) => {
        const d = heightDrag.current;
        if (!d) return;
        // A top edge grows upward, a bottom edge downward.
        const px = clampHeight(d.key, d.from + (d.up ? d.y - e.clientY : e.clientY - d.y));
        setHeights((prev) => (prev[d.key] === px ? prev : { ...prev, [d.key]: px }));
        setHeightTip({ x: e.clientX, y: e.clientY, text: tipText(d.label, px, d.own) });
      }}
      onRelease={() => {
        const d = heightDrag.current;
        if (!d) return;
        heightDrag.current = null;
        setGripLit(null);
        setHeightTip(null);
        // Back at its own size, the track keeps nothing.
        const { [d.key]: px, ...rest } = heightsRef.current;
        const next = px === undefined || Math.abs(px - d.own) < 1 ? rest : { ...rest, [d.key]: px };
        if (JSON.stringify(next) !== JSON.stringify(trackHeights ?? {})) saveHeights(next);
        else setHeights(next);
      }}
      onReset={() => {
        const { [key]: _gone, ...rest } = heightsRef.current;
        saveHeights(rest);
      }}
    />
  );
  /** The grips under the lanes of one row, at their tops in it; `clipped`, the row cuts off what spills past its foot. */
  const laneGrips = (group: LaneGroup, clipped = false) => {
    const lanes = lanesOf(group).filter((n) => laneHeights[n] > 0);
    return lanes.map((n) => heightGrip(laneNames[n], laneTops[n] + laneHeights[n], clipped && n === lanes[lanes.length - 1]));
  };

  /**
   * One row of lanes: tracks above the Original, tracks above the dub, or the
   * dub's own row (its lanes and the tracks under it). Every row draws its
   * own clips, overlaps and marks; the dub's row also what is only about it.
   */
  const laneRow = (group: LaneGroup) => {
    if (!rowShown(group)) return null;
    const lanes = lanesOf(group);
    const main = group === 'main';
    // Only the dub's row draws without lane geometry: one dub lane and nothing under it.
    const geometry = !main || laned;
    const inRow = (n: number) => laneGroups[n] === group;
    const first = lanes[0];
    const last = lanes[lanes.length - 1];
    const bandFrom = band ? Math.max(band.laneFrom, first ?? Infinity) : 0;
    const bandTo = band ? Math.min(band.laneTo, last ?? -Infinity) : -1;
    const dragged = trackDrag?.moved ? laneIndex.get(trackLane(trackDrag.id)) : undefined;
    const dropOn = fileDrop?.track && !fileDrop.video ? laneIndex.get(trackLane(fileDrop.track)) : undefined;
    return (
      <div
        ref={main ? laneRef : group === 'top' ? topRowRef : midRowRef}
        data-lane-row
        className={`relative ${groupHeight(group) > 0 ? 'border-b border-edge' : ''} bg-slate-950/70 ${lanes.length > 0 ? 'overflow-hidden' : ''} touch-none`}
        style={{ cursor: laneCursor, height: groupHeight(group) }}
        {...rowHandlers}
      >
        {geometry &&
          lanes.filter((n) => laneHeights[n] > 0).map((n) => (
            <span
              key={laneNames[n]}
              aria-hidden="true"
              className={`absolute left-0 right-0 pointer-events-none ${n !== first ? 'border-t border-edge/80' : ''} ${silencedLanes.has(laneNames[n]) ? 'bg-slate-950/60' : isTrackLane(laneNames[n]) ? 'bg-slate-900/40' : ''}`}
              style={laneBox(n)}
            />
          ))}
        <div ref={zoom.strip} className="absolute inset-0">
          {farView.far &&
            lanes
              .filter((n) => laneHeights[n] > 0 && farParts.has(n))
              .map((n) => (
                <PassageLane
                  key={`far:${laneNames[n]}`}
                  parts={farParts.get(n)!}
                  view={farView}
                  tone={dubTone}
                  from={windowStart - behind}
                  span={behind + windowSeconds + ahead}
                  band={bandOf(laneHeights[n] - 10)}
                  className={`${geometry ? '' : 'top-1.5 h-[calc(100%-0.75rem)]'} ${silencedLanes.has(laneNames[n]) ? 'opacity-35' : ''}`}
                  style={{ left: `${(-behind / windowSeconds) * 100}%`, width: `${((behind + windowSeconds + ahead) / windowSeconds) * 100}%`, ...(geometry && { top: laneTops[n] + 5, height: laneHeights[n] - 10 }) }}
                />
              ))}
          {visible
            .filter((chunk) => inRow(laneOfChunk(chunk)) && laneHeights[laneOfChunk(chunk)] > 0)
            .map((chunk) => {
              const { part } = chunk;
              const n = laneOfChunk(chunk);
              const slot = stacked.get(part.id);
              const half = slot === undefined ? null : (laneHeights[n] - 10) / 2;
              const zone = zoneOf(part.id);
              return (
                <ClipBox
                  key={part.id}
                  chunk={chunk}
                  line={chunk.original ? undefined : lineOf(chunk)}
                  rate={rate}
                  data={chunk.file ? filePeaks[chunk.file.id] ?? null : chunk.original ? sourcePeaks : bankPeaks}
                  bankOffset={chunk.original ? 0 : lineOf(chunk).bankStart / rate}
                  left={pct(part.start)}
                  width={Math.max(0.15, (partLength(part) / windowSeconds) * 100)}
                  laneTop={geometry ? laneTops[n] + 5 + (half !== null && slot === 1 ? half + 1 : 0) : undefined}
                  laneHeight={half !== null ? half - 1 + 10 : laneHeights[n]}
                  hue={laneHue(chunk)}
                  color={statusColor(chunk)}
                  speakerColor={speakerMark(chunk)}
                  chosen={part.id === selected}
                  picked={selectedSet.has(part.id)}
                  silenced={silencedLanes.has(chunk.lane)}
                  locked={!chunk.original && (committed[chunk.key]?.locked ?? false)}
                  edited={!chunk.original && isEdited(committed, chunk.key)}
                  details={false}
                  cuts={tightenPreview?.cutsByPart.get(part.id)}
                  zone={zone}
                  light={lightOf(part.id)}
                  edgeOnly={Boolean(lightOf(part.id) && (drag.current || (edgeLit!.left && edgeLit!.right)))}
                  tool={(blade && zone === null) || rangeTool}
                  shown={shownOf(part)}
                  pro
                  far={farView.far && !chunk.file}
                  onVolume={onVolume}
                />
              );
            })}
          {main && carry && (
            <span
              aria-hidden="true"
              className={`absolute ${laned ? '' : 'top-1.5 bottom-1.5'} rounded-md border-2 border-dashed pointer-events-none z-20 ${carry.home ? 'border-cyan-200 bg-cyan-300/25' : 'border-cyan-300 bg-cyan-300/15'}`}
              style={{
                left: `${pct(carry.start)}%`,
                width: `${Math.max(0.15, (carry.length / windowSeconds) * 100)}%`,
                // The clips of the original's lane with several speakers, else the one dub lane.
                ...(laned && laneBox(laneIndex.get(multi ? ORIGINAL_SPEAKER : '') ?? 0, 5)),
              }}
            />
          )}
          {main && takeRange && (
            <span
              aria-hidden="true"
              className="absolute top-0 bottom-0 border-x-2 border-indigo-300 bg-indigo-400/20 pointer-events-none z-30"
              style={{ left: `${pct(takeRange.from)}%`, width: `${((takeRange.to - takeRange.from) / windowSeconds) * 100}%` }}
            />
          )}
          {/* How far a held edge can go, as DaVinci's white lines */}
          {trimSeen?.reach && inRow(trimSeen.lane) && (
            <TrimReach
              className={geometry ? '' : 'top-1.5 bottom-1.5'}
              style={{ left: `${pct(trimSeen.reach.from)}%`, width: `${((trimSeen.reach.to - trimSeen.reach.from) / windowSeconds) * 100}%`, ...(geometry && laneBox(trimSeen.lane, 5)) }}
            />
          )}
          {/* Where two lines of one lane play over each other: both are heard, nothing is cut */}
          {overlaps
            .filter((o) => inRow(o.lane) && onScreen(o.from, o.to))
            .map((o) => (
              <span
                key={`${o.a.part.id}|${o.b.part.id}`}
                title={`${o.a.original ? 'Clip' : 'Line'} ${o.a.label} and ${o.b.original ? 'clip' : 'line'} ${o.b.label} play over each other for ${(o.to - o.from).toFixed(2)} s`}
                className={`absolute ${geometry ? '' : 'top-1 bottom-1'} border-x-2 border-rose-400 ${oneTrack && laneNames[o.lane] === '' ? 'border-t-[3px] bg-rose-500/10' : 'bg-rose-500/35'} pointer-events-none z-20`}
                style={{
                  left: `${pct(o.from)}%`,
                  width: `${Math.max(0.15, ((o.to - o.from) / windowSeconds) * 100)}%`,
                  // Stacked on one Dub track both lines stay in sight: a frame, not a hatch over them.
                  ...(!(oneTrack && laneNames[o.lane] === '') && { backgroundImage: 'repeating-linear-gradient(135deg, rgba(251,113,133,0.55) 0 4px, transparent 4px 8px)' }),
                  ...(geometry && laneBox(o.lane, 4)),
                }}
              />
            ))}
          {band && bandFrom <= bandTo && (
            <span
              aria-hidden="true"
              className={`absolute ${geometry ? '' : 'top-0 bottom-0'} border border-dashed border-indigo-300/80 bg-indigo-400/10 pointer-events-none z-20`}
              style={{
                left: `${pct(band.from)}%`,
                width: `${((band.to - band.from) / windowSeconds) * 100}%`,
                ...(geometry && { top: laneTops[bandFrom], height: laneTops[bandTo] + laneHeights[bandTo] - laneTops[bandFrom] }),
              }}
            />
          )}
          {/* Where the picked line's original starts */}
          {main && currentUnit && onScreen(currentUnit.srcStart, currentUnit.srcStart) && (
            <span aria-hidden="true" className="absolute top-0 bottom-0 border-l border-dashed border-amber-300/80 pointer-events-none" style={{ left: `${pct(currentUnit.srcStart)}%` }} />
          )}
          {/* The volume line of each sound track, and of the dub where it is on one track */}
          {lanes.map((n) => {
            const track = trackById.get(trackOfLane(laneNames[n]) ?? '');
            const bus = !track && main && laneNames[n] === '' ? videoBridge?.busLines : null;
            if ((!track && !bus) || !(laneHeights[n] > 0)) return null;
            const locked = lockSet.has(lockKeyOf(laneNames[n]));
            return (
              <TrackVolumeLine
                key={`line:${laneNames[n]}`}
                name={track?.name ?? 'Dub'}
                line={track ? track.line : bus!.dub}
                editing={linesOn && !locked && !blade && !rangeTool}
                onChange={(line) => (track ? setTrackLine(track.id, line) : bus!.onChange('dub', line))}
                pct={pct}
                timeAt={timeAt}
                from={windowStart - behind}
                to={windowStart + windowSeconds + ahead}
                style={{ top: geometry ? laneTops[n] : 0 }}
                height={laneHeights[n]}
              />
            );
          })}
          {fileDrop && !fileDrop.video && onScreen(fileDrop.at, fileDrop.at) && (
            <span aria-hidden="true" className="absolute top-0 bottom-0 z-30 border-l-2 border-indigo-300 pointer-events-none" style={{ left: `${pct(fileDrop.at)}%` }} />
          )}
        </div>
        {main && !bankPeaks && bankBlob && <span className="absolute right-2 bottom-1 text-[10px] text-slate-500 pointer-events-none">Drawing the waveforms…</span>}
        {/* A locked track, hatched as in DaVinci */}
        {lockSet.size > 0 &&
          lanes
            .filter((n) => laneHeights[n] > 0 && lockSet.has(lockKeyOf(laneNames[n])))
            .map((n) => (
              <span
                key={`lock:${laneNames[n]}`}
                aria-hidden="true"
                data-locked-lane=""
                className={`absolute left-0 right-0 z-[19] pointer-events-none ${geometry ? '' : 'top-0 bottom-0'}`}
                style={{ background: 'repeating-linear-gradient(135deg, rgba(10,11,13,0.5) 0 5px, transparent 5px 11px)', ...(geometry && laneBox(n)) }}
              />
            ))}
        {/* A track being dragged up or down: its lane lit, and where it would go */}
        {dragged !== undefined && inRow(dragged) && (
          <span aria-hidden="true" className="absolute left-0 right-0 z-20 pointer-events-none bg-indigo-400/10" style={laneBox(dragged)} />
        )}
        {trackDropLine?.group === group && (
          <span aria-hidden="true" className="absolute left-0 right-0 z-30 h-0.5 -mt-px bg-indigo-400 pointer-events-none" style={{ top: trackDropLine.top }} />
        )}
        {/* Files dragged over a track: the lane they would go on */}
        {dropOn !== undefined && inRow(dropOn) && (
          <span aria-hidden="true" className="absolute left-0 right-0 z-30 pointer-events-none bg-indigo-400/15 border-y-2 border-indigo-400/70" style={laneBox(dropOn)} />
        )}
        {/* Heights change from the track heads only, as in Resolve: the lanes keep every press for the clips. */}
      </div>
    );
  };

  /** One track's header, as its lane: name, clips, mute, solo, level and menu; drag it to move the track. */
  /** "N Clips" under a sound head's name, as DaVinci's tracks say (placed by index.css); Edit timing too since its Mock B (2026-12-19). */
  const clipCountTag = (n: number) => <span data-clip-count className="text-[10px] text-slate-400 tabular-nums pointer-events-none">{n} {n === 1 ? 'Clip' : 'Clips'}</span>;
  // Edit timing counts the Original's lines, drawn there as clips one by one; Video edit keeps its own count (the whole source is one clip there).
  const sourceClipCount = compactVideo ? Math.max(1, chunks.filter((c) => c.original && !c.file).length) : baseReport.units.length;
  const dubClipCount = chunks.filter((c) => !c.file && !c.original).length;
  /** Lines of each speaker that are heard, for the list on the one Dub track. */
  const speakerLines = new Map<string, number>();
  const counted = new Set<string>();
  for (const c of chunks) {
    // A line cut in pieces is one line still.
    if (c.file || c.original || c.part.muted || counted.has(c.key)) continue;
    counted.add(c.key);
    speakerLines.set(c.lane, (speakerLines.get(c.lane) ?? 0) + 1);
  }
  /** The padlock on a track's name, as on the picture's tracks. */
  const lockButton = (key: string) => {
    if (!onLockedLanesChange) return undefined;
    const on = lockSet.has(key);
    const name = key === DUB_LOCK ? 'the dub' : lockName(key);
    return (
      <button
        type="button"
        data-track-lock=""
        aria-pressed={on}
        data-on={on || undefined}
        aria-label={`${on ? 'Unlock' : 'Lock'} ${name}`}
        title={on ? `Locked: nothing on ${name === 'the dub' ? 'the dub' : 'this track'} moves, trims or cuts by hand. Click to unlock` : `Lock ${name}: nothing on it moves, trims or cuts by hand${key === DUB_LOCK ? '. Sync, retakes and Auto-fix still work' : ''}`}
        onClick={() => toggleLock(key)}
        className={`shrink-0 w-5 h-5 -my-1 rounded-md grid place-items-center hover:bg-slate-800 cursor-default ${on ? 'text-amber-300' : 'text-slate-500 hover:text-slate-100'}`}
      >
        {on ? <Lock className="w-3 h-3" /> : <LockOpen className="w-3 h-3" />}
      </button>
    );
  };
  const trackHeadFor = (track: AudioTrack) => {
    const own = chunks.filter((c) => c.file && c.lane === trackLane(track.id));
    const first = own[0]?.file && trackFiles[own[0].file.id];
    const caption = first
      ? `${first.name} · ${first.sampleRate / 1000} kHz ${first.channels > 1 ? 'stereo' : 'mono'}${new Set(own.map((c) => c.file!.id)).size > 1 ? ' · and more' : ''}`
      : 'Drop audio on this lane';
    return (
      <TrackLaneHead
        key={track.id}
        track={track}
        clips={own.filter((c) => !c.part.muted).length}
        caption={caption}
        heard={!silencedLanes.has(trackLane(track.id))}
        monitor={audio?.monitor[track.id] ?? { muted: false, solo: false }}
        renaming={renamingTrack === track.id}
        onMonitor={(patch) => audio?.onMonitor(track.id, patch)}
        onLevel={(db) => setTrackLevel(track.id, db)}
        onRename={(name) => renameTrack(track.id, name)}
        onStartRename={() => setRenamingTrack(track.id)}
        onMenu={(x, y) => {
          if (!pickedHeads.includes(track.id)) pickHead(track.id);
          setTrackMenu({ x, y, track: track.id });
        }}
        picked={pickedHeads.includes(track.id)}
        onDragStart={(e) => startTrackDrag(e, track.id)}
        dragging={Boolean(trackDrag?.moved && trackDrag.id === track.id)}
        lock={lockButton(trackLane(track.id))}
        first={false}
        badge={`A${baseLanes.length + tracks.findIndex((t) => t.id === track.id) + 1}`}
        height={laneHeights[laneIndex.get(trackLane(track.id)) ?? 0]}
      />
    );
  };
  /** The headers of a row of tracks above the Original or above the dub, as tall as its lanes. */
  const trackHeadRow = (group: 'top' | 'mid', list: AudioTrack[]) =>
    rowShown(group) && (
      <div className="relative flex flex-col border-b border-edge" style={{ height: groupHeight(group) }}>
        {trackDropLine?.group === group && (
          <span aria-hidden="true" className="absolute left-0 right-0 z-30 h-0.5 -mt-px bg-indigo-400 pointer-events-none" style={{ top: trackDropLine.top }} />
        )}
        {list.filter((track) => soundShown(trackLane(track.id))).map((track, k) => (k === 0 ? React.cloneElement(trackHeadFor(track), { first: true }) : trackHeadFor(track)))}
        {laneGrips(group)}
      </div>
    );

  /** Zooms so the picked lines fill the lanes, with a little room either side. */
  const zoomToPicked = () => {
    const list = group.length > 0 ? group : current ? [current] : [];
    if (list.length === 0) return say('Pick a line first.');
    const from = Math.min(...list.map((c) => c.part.start));
    const to = Math.max(...list.map((c) => partEnd(c.part)));
    const pad = Math.max(0.4, (to - from) * 0.15);
    zoom.setFollow(false);
    zoom.zoomTo(to - from + pad * 2, from - pad, 0);
  };
  const splitPausesClick = tighten?.settings.silence === 'keep' ? closeTighten : openSplit;
  const tightenClick = tighten?.settings.silence === 'remove' ? closeTighten : openTighten;
  const splitPausesTitle = "Cut in the middle of every pause, as REAPER's Dynamic split: nothing moves, nothing is taken out";
  const tightenTitle = 'Take the long silences out and close the parts up back to back: see what is cut, listen, then apply';
  /** Mute, Lock, Split at pauses and Tighten for the picked lines: icons, their names on hover. */
  const lineIconActions = (
    <>
      <IconButton label={group.length > 0 && group.every((c) => c.part.muted) ? 'Unmute' : 'Mute'} shortcut="M" onClick={act.mute}>
        <VolumeX className="w-3.5 h-3.5" />
      </IconButton>
      <IconButton label={currentLocked ? 'Unlock: Sync again may move it' : 'Lock: Sync again leaves it where it is'} shortcut="L" onClick={act.lock}>
        {currentLocked ? <LockOpen className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
      </IconButton>
      <IconButton label={`Split at pauses: ${splitPausesTitle}`} shortcut="D" onClick={splitPausesClick}>
        <ScissorsLineDashed className="w-3.5 h-3.5" />
      </IconButton>
      <IconButton label={`Tighten: ${tightenTitle}`} shortcut="Q" onClick={tightenClick}>
        <FoldHorizontal className="w-3.5 h-3.5" />
      </IconButton>
    </>
  );
  /** The zoom buttons, at the top right of the page. */
  /** The names column: narrower in Video edit, where the heads keep to one line. */
  const headCols = renderTrackHead || laneNames.length > 1 ? (compactVideo ? 'grid-cols-[calc(13rem+8px)_minmax(0,1fr)]' : 'grid-cols-[12.5rem_minmax(0,1fr)]') : 'grid-cols-[5.5rem_minmax(0,1fr)]';
  /** A group's header in the names column: click to open or fold it. */
  const groupHead = (id: string, label: string, count: number, color: string) => {
    const open = !isFolded(id);
    return (
      <button
        key={`group:${id}`}
        type="button"
        onClick={() => setFolded([id], open)}
        aria-expanded={open}
        data-group-head={compactVideo || undefined}
        title={open ? `Fold ${label} into one row` : `Open ${label}: ${count} lanes`}
        className={
          compactVideo
            ? 'relative w-full shrink-0 pl-2 pr-1.5 flex items-center gap-1 border-b border-edge bg-slate-900/30 hover:bg-slate-800/50 text-left text-[10.5px] text-slate-500 cursor-default'
            : 'w-full shrink-0 px-2 flex items-center gap-1.5 border-b border-edge bg-slate-950/70 hover:bg-slate-800/60 text-left text-[11px] font-semibold text-slate-200 cursor-default'
        }
        style={{ height: open ? GROUP_OPEN_PX : GROUP_FOLDED_PX }}
      >
        <ChevronDown className={`w-3 h-3 shrink-0 text-slate-500 transition-transform ${open ? '' : '-rotate-90'}`} />
        {compactVideo ? (
          <>
            {/* Folded, its colour stands at the edge as a lane's does */}
            {!open && <span aria-hidden="true" className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r" style={{ backgroundColor: color }} />}
            <span className="truncate font-medium text-slate-400">{label}</span>
            <span className="shrink-0 tabular-nums">· {count}</span>
          </>
        ) : (
          <>
            <span className="w-2 h-2 shrink-0 rounded-sm" style={{ backgroundColor: color }} />
            <span className="truncate">{label}</span>
            <span className="shrink-0 rounded bg-slate-800 px-1 font-mono text-[10px] font-normal text-slate-400">{count}</span>
          </>
        )}
      </button>
    );
  };
  /** A group's row in the lanes: open, a thin band; folded, every lane's clips as thin bars, and a click opens it. */
  const groupStrip = (id: string, label: string, rows: { start: number; end: number; color: string; pick?: () => void }[][]) => {
    const open = !isFolded(id);
    const rowPx = Math.max(3, Math.min(7, (GROUP_FOLDED_PX - 6) / Math.max(1, rows.length)));
    /** Opens the group; a click on a bar (its own row first, else any row) also picks that clip. */
    const openAt = (e: React.MouseEvent<HTMLDivElement>) => {
      const t = timeAt(e.clientX);
      const row = Math.floor((e.clientY - e.currentTarget.getBoundingClientRect().top - 3) / rowPx);
      const covers = (b: { start: number; end: number; pick?: () => void }) => b.pick && t >= b.start && t <= b.end;
      const hit = rows[row]?.find(covers) ?? rows.flat().find(covers);
      setFolded([id], false);
      hit?.pick?.();
    };
    return (
      <div
        key={`group:${id}`}
        className={`relative border-b border-edge overflow-hidden ${open ? 'bg-slate-950/70' : 'bg-slate-950/50 cursor-default'}`}
        style={{ height: open ? GROUP_OPEN_PX : GROUP_FOLDED_PX }}
        onClick={open ? undefined : openAt}
        title={open ? undefined : `${label}: click to open · click a clip's bar to open and pick it`}
      >
        {!open && (
          <div ref={zoom.strip} className="absolute inset-0 pointer-events-none">
            {rows.map((bars, row) =>
              bars
                .filter((b) => onScreen(b.start, b.end))
                .map((b, k) => (
                  <span
                    key={`${row}:${k}`}
                    className="absolute rounded-[2px]"
                    style={{ left: `${pct(b.start)}%`, width: `${Math.max(0.15, ((b.end - b.start) / windowSeconds) * 100)}%`, top: 3 + row * rowPx, height: Math.max(2, rowPx - 1), background: b.color }}
                  />
                ))
            )}
          </div>
        )}
      </div>
    );
  };
  const extraHead = (lane: ExtraLane, inGroup = false) => (
    <div
      key={lane.key}
      data-video-drop={lane.fileDrop}
      data-video-track={lane.videoTrack}
      data-live={compactVideo && lane.label === 'V1' ? '' : undefined}
      data-track-head={tv ? '' : undefined}
      data-head-picked={tv ? headPicked(extraHeightKey(lane.key)) : undefined}
      className={`calm-row relative ${compactVideo ? 'pl-3 pr-1.5 text-[11.5px] text-slate-300' : inGroup ? 'pl-5 pr-2' : 'px-2'} flex items-center gap-1.5 overflow-hidden border-b border-edge`}
      style={{ height: extraHeight(lane) }}
      onClick={tv ? (e) => {
        if (!(e.target as HTMLElement).closest('button, input, [data-height-key]')) pickHead(extraHeightKey(lane.key), e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'add' : 'one');
      } : undefined}
      onContextMenu={!tv ? lane.onHeadMenu : (e) => {
        const id = extraHeightKey(lane.key);
        if (!pickedHeads.includes(id)) pickHead(id);
        if (lane.onHeadMenu) return lane.onHeadMenu(e, sightFor(id));
        e.preventDefault();
        setTrackMenu({ x: e.clientX, y: e.clientY, track: null, head: id });
      }}
    >
      {/* Mock D (2026-12-18): the edge says only the kind of track, as DaVinci's: captions grey, video blue, the rest their own colour */}
      {compactVideo && <span aria-hidden="true" className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r" style={{ backgroundColor: lane.kind === 'captions' ? '#6b7280' : lane.kind === 'video' ? '#3b82f6' : lane.color ?? '#a78bfa' }} />}
      {lane.head}
      {/* DaVinci's "1 Clip" under a track's name; shown when the track is tall enough (index.css) */}
      {compactVideo && lane.bars && (
        <span data-clip-count className="hidden text-[10px] text-slate-400 tabular-nums">
          {lane.bars?.length ?? 0} {(lane.bars?.length ?? 0) === 1 ? 'Clip' : 'Clips'}
        </span>
      )}
      {compactVideo && heightGrip(extraHeightKey(lane.key), extraHeight(lane), false, true)}
    </div>
  );

  const secondsOnScreen = windowSeconds < 1 ? `${Math.round(windowSeconds * 1000)} ms` : windowSeconds < 60 ? `${Math.round(windowSeconds)} s` : `${(windowSeconds / 60).toFixed(1)} min`;
  const fitButton = (
    <button type="button" onClick={zoom.fitAll} disabled={!zoom.zoomed} title="Fit: whole track (Shift + Z; again to zoom back)" aria-label="Fit" className={`h-8 ${compactVideo ? 'w-8 justify-center' : 'px-2'} rounded-lg flex items-center gap-1.5 text-xs text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 cursor-default`}>
      <Maximize2 className="w-3.5 h-3.5" />{compactVideo ? null : <span data-bar-label> Fit</span>}
    </button>
  );
  const lineZoomButton = (
    <button type="button" onClick={zoomToPicked} disabled={!current && group.length === 0} title="Zoom to the picked line" aria-label="Zoom to the picked line" className={`h-8 ${compactVideo ? 'w-8 justify-center' : 'px-2'} rounded-lg flex items-center gap-1.5 text-xs text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 cursor-default`}>
        <ScanSearch className="w-3.5 h-3.5" />{compactVideo ? null : <span data-bar-label> Line</span>}
      </button>
  );
  const zoomGroup = (
    <div className={'vgroup flex items-center gap-px rounded-[9px] border border-edge bg-slate-950 p-[2px]'} role="group" aria-label="Zoom">
      {/* Video edit: Fit first, then − slider +, as DaVinci's bar (user, 2026-12-24) */}
      {/* Edit timing too since its panels (2026-12-26): Fit, Line, then − slider + */}
      {fitButton}
      {fullTools && lineZoomButton}
      <button type="button" onClick={() => zoom.zoomBy(2)} disabled={!zoom.canZoomOut} title="Zoom out (−)" aria-label="Zoom out" className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 cursor-default">
        <Minus className="w-4 h-4" />
      </button>
      {(
        // A slider, as Resolve's, from past the whole video to a few frames; the playhead stays put.
        <input
          type="range"
          min={0}
          max={100}
          step={0.5}
          value={Math.round(clamp(Math.log(zoom.maxSpan / windowSeconds) / Math.log(zoom.maxSpan / SLIDER_MIN_SECONDS), 0, 1) * 200) / 2}
          onChange={(e) => {
            const span = zoom.maxSpan * (SLIDER_MIN_SECONDS / zoom.maxSpan) ** (Number(e.currentTarget.value) / 100);
            const at = clamp((currentTime - windowStart) / windowSeconds, 0, 1);
            zoom.setFollow(false);
            zoom.zoomTo(span, currentTime, at);
          }}
          aria-label="Zoom"
          aria-valuetext={secondsOnScreen}
          title={`Zoom · ${secondsOnScreen} on screen`}
          className={`ve-slider cursor-default ${compactVideo ? 'w-28' : 'w-20'}`}
        />
      )}
      <button type="button" onClick={() => zoom.zoomBy(0.5)} disabled={!zoom.canZoomIn} title="Zoom in (=)" aria-label="Zoom in" className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 cursor-default">
        <Plus className="w-4 h-4" />
      </button>
    </div>
  );
  const lineMenu = menu && current ? menuEntries() : null;
  /** Every action in the menu, side menu included: an entry's own shortcut runs it from the open menu too. */
  const menuItems: MenuItem[] = lineMenu
    ? [...lineMenu.quick, ...lineMenu.list.flatMap((entry) => (entry === 'rule' ? [] : 'sub' in entry ? (entry.sub.filter((x) => x !== 'rule') as MenuItem[]) : [entry]))]
    : [];
  const runEntry = (entry: MenuItem) => {
    closeMenu();
    entry.run();
  };

  // In Video edit the controls sit below the lanes, so picking a line does not move it under the pointer.
  // Edit timing (Mock C): under the lanes too, a flat row that shows only while a line is picked.
  const lineSection = (current || group.length > 1) && (
    <section
      aria-label="Picked line"
      className={`flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 px-3 min-w-0 ${compactVideo ? 'min-h-[2.75rem] py-1.5 rounded-xl border border-edge bg-slate-950/60' : 'min-h-[2.5rem] py-1 border-t border-black/50 bg-slate-900'}`}
    >
      {group.length > 1 ? (
        <>
          <span className="text-[13px] font-semibold text-slate-100 whitespace-nowrap">{group.length} lines picked</span>
          <span className="min-w-0 max-w-[14rem] truncate font-mono text-[11.5px] text-slate-400" title={group.map((c) => c.label).join(', ')}>
            {group.map((c) => c.label).join(', ')}
          </span>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5" title="What you set here goes to every picked line">
            <NumberField
              key={`speed-${selectedIds.join()}`}
              label="Speed"
              unit="%"
              value={(() => {
                const dubbed = group.filter((c) => !c.original);
                const first = dubbed[0]?.part.rate;
                return first !== undefined && dubbed.every((c) => Math.abs(c.part.rate - first) < 1e-6) ? first * 100 : null;
              })()}
              step={1}
              digits={0}
              width="2.5rem"
              defaultValue={100}
              onCommit={(v) => setGroupRate(v / 100)}
            />
            <NumberField
              key={`gain-${selectedIds.join()}`}
              label="Gain"
              unit="dB"
              value={group.every((c) => Math.abs(c.part.gainDb - group[0].part.gainDb) < 1e-6) ? group[0].part.gainDb : null}
              step={0.5}
              digits={1}
              width="2.5rem"
              defaultValue={0}
              onCommit={(v) => setGroupField({ gainDb: clamp(Math.round(v * 2) / 2, MIN_GAIN_DB, MAX_GAIN_DB) }, 'Set the gain of')}
            />
            <NumberField
              key={`in-${selectedIds.join()}`}
              label="Fade in"
              unit="ms"
              value={group.every((c) => Math.abs(c.part.fadeIn - group[0].part.fadeIn) < 1e-6) ? group[0].part.fadeIn * 1000 : null}
              step={10}
              digits={0}
              width="2.75rem"
              defaultValue={0}
              onCommit={(v) => setGroupField({ fadeIn: Math.max(0, v) / 1000 }, 'Fade in')}
            />
            <NumberField
              key={`out-${selectedIds.join()}`}
              label="Fade out"
              unit="ms"
              value={group.every((c) => Math.abs(c.part.fadeOut - group[0].part.fadeOut) < 1e-6) ? group[0].part.fadeOut * 1000 : null}
              step={10}
              digits={0}
              width="2.75rem"
              defaultValue={0}
              onCommit={(v) => setGroupField({ fadeOut: Math.max(0, v) / 1000 }, 'Fade out')}
            />
          </span>
          <span className="ml-auto flex flex-wrap items-center gap-1">
            {compactVideo ? (
            <>
            <LineAction label="Align" shortcut="A" onClick={act.align} title="Move each line so its first word starts with the original's">
              <AlignStartVertical className="w-3.5 h-3.5 text-slate-400" />
            </LineAction>
            {lineIconActions}
            <span aria-hidden="true" className="w-px h-4 bg-slate-700 mx-0.5" />
            <IconButton
              label="Everything for these lines"
              shortcut="Right-click"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                openMenu(r.right - 240, r.bottom + 4, null);
              }}
            >
              <MoreHorizontal className="w-4 h-4" />
            </IconButton>
            </>
            ) : null}
            <button type="button" onClick={() => setSelectedIds([])} className="h-7 px-2 rounded-md text-[11px] text-slate-500 hover:text-slate-300 cursor-default">
              Clear <kbd className="font-mono">Esc</kbd>
            </button>
          </span>
        </>
      ) : current ? (
        <>
          {!compactVideo && !current.file && !current.original && (
            <span className="rounded px-1.5 py-px font-mono text-[11.5px] font-bold text-slate-950 whitespace-nowrap" style={{ background: laneHue(current) }}>
              {current.label}
            </span>
          )}
          {current.file ? (
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap" style={{ background: withAlpha(laneHue(current), 0.14), color: laneHue(current) }}>
              {trackById.get(trackOfLane(current.lane) ?? '')?.name ?? 'Track'}
            </span>
          ) : current.original ? (
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap" style={{ background: withAlpha(ORIGINAL_HUE, 0.14), color: ORIGINAL_HUE }}>original voice</span>
          ) : null}
          {!current.original && currentLocked && (
            <span className="flex items-center gap-1 text-[11px] text-slate-500 whitespace-nowrap" title="Locked: Sync again leaves it where it is">
              <Lock className="w-3 h-3" /> Locked
            </span>
          )}
          {!current.original && !currentLocked && isEdited(committed, current.key) && (
            <span className="text-[11px] text-slate-500 whitespace-nowrap" title="Not locked: Sync again places it itself, and its edits go">
              Not locked
            </span>
          )}
          {current.file ? (
            <span className="flex-1 min-w-[8rem] truncate text-[12px] text-slate-300" title="Its edges trim it into more of the file; Alt + Shift + drag slips which stretch it plays; drag it up or down onto another track.">
              {current.file.name} from <span className="font-mono">{formatTime(current.part.from)}</span> to <span className="font-mono">{formatTime(current.part.to)}</span>
            </span>
          ) : current.original ? (
            <span className="flex-1 min-w-[8rem] truncate text-[12px] text-slate-300" title="Its edges trim it into more of the original; Alt + Shift + drag slips which stretch it plays; Alt + drag copies it.">
              The original from <span className="font-mono">{formatTime(current.part.from)}</span> to <span className="font-mono">{formatTime(current.part.to)}</span>
            </span>
          ) : null}
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">{lineFields(current, false)}</span>
          {!compactVideo ? null : (
            // Edit timing (Mock B): no buttons here; every action is in the line's right-click menu and on its key.
          <span className="ml-auto flex flex-wrap items-center gap-1">
            <IconButton label="Play from here" shortcut="/" onClick={() => onPlayFrom(Math.max(0, current.part.start - 0.3))}>
              <Play className="w-3.5 h-3.5" />
            </IconButton>
            {current.original ? (
              <IconButton label={current.file ? 'Remove clip' : 'Take off the dub'} shortcut="Del" onClick={() => act.remove()}>
                <Trash2 className="w-3.5 h-3.5" />
              </IconButton>
            ) : (
              <>
                <LineAction label="Split" shortcut="S" onClick={act.split} title="Cut the line at the playhead">
                  <SquareSplitHorizontal className="w-3.5 h-3.5 text-slate-400" />
                </LineAction>
                <LineAction label="Join" shortcut="G" onClick={act.join} title="Join this part to the next part of its line">
                  <Link2 className="w-3.5 h-3.5 text-slate-400" />
                </LineAction>
                {currentProblem?.fix !== 'align' && (
                  <LineAction label="Align" shortcut="A" onClick={act.align} title="Move the line so its first word starts with the original's">
                    <AlignStartVertical className="w-3.5 h-3.5 text-slate-400" />
                  </LineAction>
                )}
                {onOpenTakes && (
                  <LineAction label="Takes" shortcut="T" onClick={() => openTakes()} title={current && !current.original && partsToRetake(current) ? 'Voice new takes of the picked part alone, or of the whole line, and use one' : 'Voice new takes of the line, or of some of its words, and use one'}>
                    <Mic className="w-3.5 h-3.5 text-slate-400" />
                  </LineAction>
                )}
                <span aria-hidden="true" className="w-px h-4 bg-slate-700 mx-0.5" />
                {lineIconActions}
                <IconButton label="Reset line" onClick={act.reset}>
                  <RotateCcw className="w-3.5 h-3.5" />
                </IconButton>
              </>
            )}
            <IconButton
              label="Everything for this line"
              shortcut="Right-click"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                openMenu(r.right - 240, r.bottom + 4, null);
              }}
            >
              <MoreHorizontal className="w-4 h-4" />
            </IconButton>
          </span>
          )}
        </>
      ) : null}
      {compactVideo && (
        <IconButton label="Clear selection" onClick={() => {
          setSelected(null);
          rootRef.current?.focus({ preventScroll: true });
        }}>
          <X className="w-3.5 h-3.5" />
        </IconButton>
      )}
    </section>
  );
  /*
   * Edit timing (Mock B, 2026-12-19, docs/edit-timing-video-edit-timeline-mocks.html): one line bar under the lanes, the
   * line's words (from the page, `lineCard`) with the picked line's lock, speed, gain and fades, and under it a 24 px
   * status bar as Video edit's: Snap, Right-click for more while something is picked, and whether the dub is saved.
   */
  const dubLinePicked = current && !current.file && !current.original && group.length <= 1 ? current : null;
  const pickedFields = dubLinePicked && (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      {currentLocked ? (
        <span className="flex items-center gap-1 text-[11px] text-slate-400 whitespace-nowrap" title="Locked: Sync again leaves it where it is">
          <Lock className="w-3 h-3" /> Locked
        </span>
      ) : isEdited(committed, dubLinePicked.key) ? (
        <span className="text-[11px] text-slate-500 whitespace-nowrap" title="Not locked: Sync again places it itself, and its edits go">
          Not locked
        </span>
      ) : null}
      {lineFields(dubLinePicked, false)}
    </span>
  );
  const toldSave = useToldSave(status.state === 'ready' ? 'saved' : status.state === 'error' ? 'error' : 'saving');
  const statusFoot = (
    <footer className={`h-[24px] shrink-0 flex items-center gap-4 px-3 border-t border-black/50 text-[11px] text-slate-400 whitespace-nowrap ${toldSave === 'error' ? 'bg-rose-900' : 'bg-slate-900'}`}>
      <span className={snap ? 'text-slate-300' : 'text-slate-500'}>Snap {snap ? 'on' : 'off'}</span>
      {fullTools && dubOverlaps.length > 0 && (
        <span className="font-semibold text-rose-300" title="Lines playing over each other, marked red on the lane. Both are heard there.">
          {dubOverlaps.length} overlap{dubOverlaps.length === 1 ? '' : 's'}
        </span>
      )}
      {toldSave !== 'error' && (current || group.length > 1) && <span className="text-slate-500">Right-click for more</span>}
      <span className="flex-1 min-w-0 flex">
        {toldSave === 'error' ? <SaveFault message={status.message} onRetry={onRetry} /> : status.notice && !toast ? <span role="status" className="min-w-0 truncate text-amber-300" title={status.notice}>{status.notice}</span> : null}
      </span>
      <SaveSlot told={toldSave} message={status.message} onRetry={onRetry} />
    </footer>
  );
  const pickedLineBar = compactVideo ? (
    lineSection
  ) : (
    <>
      {lineCard && (dubLinePicked || (!current && group.length <= 1))
        ? lineCard({ pickedKey: dubLinePicked?.key ?? null, label: dubLinePicked?.label ?? null, hue: dubLinePicked ? laneHue(dubLinePicked) : null, idleHue: clipsByLine ? null : DAVINCI_AUDIO, fields: pickedFields || null })
        : lineSection}
      {statusFoot}
    </>
  );

  return (
    <div
      ref={rootRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onDragOver={
        audio || onDropVideo || onDropTitle
          ? (e) => {
              if (onDropTitle && [...e.dataTransfer.types].includes(TITLE_DRAG_TYPE)) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                // Video edit shows where a Library card would land (it knows the lanes; this knows the time).
                window.dispatchEvent(new CustomEvent('dhvani-title-dragover', { detail: { at: dropTarget(e.clientX, e.clientY).at, x: e.clientX, y: e.clientY } }));
                return;
              }
              if (audio || onDropVideo) onFileDragOver(e);
            }
          : undefined
      }
      onDragLeave={audio || onDropVideo ? onFileDragLeave : undefined}
      onDrop={
        audio || onDropVideo || onDropTitle
          ? (e) => {
              const title = onDropTitle ? e.dataTransfer.getData(TITLE_DRAG_TYPE) : '';
              if (title) {
                e.preventDefault();
                onDropTitle?.(title, dropTarget(e.clientX, e.clientY).at);
                return;
              }
              if (audio || onDropVideo) onFileDrop(e);
            }
          : undefined
      }
      aria-label="Audio edit"
      className={`flex flex-col border focus:outline-none focus-visible:ring-1 focus-visible:ring-indigo-500/60 ${compactVideo ? 'flex-1 min-h-0 gap-2 px-2 pb-2 pt-0.5 rounded-xl border-edge bg-slate-950/70' : 'et-panel flex-1 border-transparent bg-slate-950'}`}
    >
      {/* One row: the title, the tools, and on the right whether the audio has caught up, Reset and Done. Names and shortcuts show on hover.
          Edit timing (Mock C, 2026-12-11): a DaVinci bar, the playhead's timecode large at its left, the tools in small strips. */}
      <div data-tight={compactVideo && barTight ? barTight : undefined} className={`relative z-40 shrink-0 items-center ${compactVideo ? 've-bar grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] gap-2' : 'et-bar grid grid-cols-[minmax(max-content,1fr)_auto_minmax(0,1fr)] gap-2 min-h-[38px] px-2 py-1 bg-slate-900 border-b border-black/50'}`}>
        {/* Video edit (2026-12-18, docs/video-edit-davinci-replica-mock.html): three parts, as DaVinci's bar: the name and the view on the left, the tools in the middle, zoom and ⋯ on the right */}
        {/* Edit timing (2026-12-26, docs/audio-edit-davinci-mock.html): the edit tools at the left, play in the middle, zoom and ⋯ at the right. Play goes right when the tools need the room, never under them */}
        <div className={compactVideo ? 'contents' : 'flex min-w-0 items-center gap-1.5'}>
        <div className={compactVideo ? 'flex min-w-0 items-center gap-2' : 'contents'}>
        {compactVideo ? (
          // Said once, over the picture: DaVinci's bar starts with its view button too (user, 2026-12-24).
          <h3 className="sr-only">{title}</h3>
        ) : (
          // Mock E (2026-12-18): as Video edit's bar, the panel's name small at the left; the timecode is large in the corner over the heads.
          !bareBar && <h3 className="pl-1 pr-2 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-300 whitespace-nowrap" title={title}>Audio edit</h3>
        )}
          {compactVideo && (
              // View: how the lanes look, never what they hold.
              <span role="group" aria-label="View" className="flex items-center gap-0.5">
                {tv ? (() => {
                  // Tracks shown: one button for every track, one kind, or only the picked ones (docs/track-view-mock.html, 2027-01-01).
                  // Only kinds with something on them: a kind with no clips is left out (unless it is the one picked).
                  const on = (kind: LaneKind) => (extraLanes ?? []).some((lane) => lane.kind === kind && (lane.bars?.length ?? 0) > 0);
                  const count = (kind: ViewTrack['kind']) => viewTracks.filter((t) => t.kind === kind && !t.off).length;
                  const all = viewTracks.filter((t) => !t.off || inSight.includes(t)).length;
                  const kinds: { value: LaneKind; label: string }[] = [{ value: 'captions', label: 'Captions' }, { value: 'text', label: 'Text' }, { value: 'video', label: 'Video' }];
                  const kindName = typeof tv.value !== 'string' ? 'Tracks' : kinds.find((k) => k.value === tv.value)?.label ?? 'Audio';
                  const pickedKey = ownHint('Shift + H');
                  const options = [
                    { value: 'all', label: 'All tracks', hint: String(viewTracks.filter((t) => !t.off).length) },
                    ...kinds.filter((k) => on(k.value) || tv.value === k.value).map((k) => ({ ...k, hint: count(k.value) > 0 ? String(count(k.value)) : undefined })),
                    { value: 'audio', label: 'Audio', hint: String(count('audio')) },
                    { value: 'picked', label: 'Only the picked tracks', hint: pickedKey || undefined, disabled: pickedHeads.length === 0, ...(pickedHeads.length === 0 && { description: 'Click track names first, Ctrl + click for more' }) },
                  ];
                  return (
                    <>
                      {/* Timeline View Options, as DaVinci's: every video track's or every audio track's height at once */}
                      <TimelineDisclosure label="View options: how clips look, track heights" iconOnly wide align="start" icon={<Rows3 className="w-4 h-4" />}>
                        {() => (
                          <div className="w-full min-w-0 p-2 flex flex-col gap-3">
                            {videoBridge?.clipLook && (
                              <>
                                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Video clips show</div>
                                <div role="radiogroup" aria-label="Video clips show" className="grid grid-cols-3 gap-1.5">
                                  {videoBridge.clipLook.options.map(({ id, label, icon: Icon }) => {
                                    const on = videoBridge.clipLook?.value === id;
                                    return (
                                      <button
                                        key={id}
                                        type="button"
                                        role="radio"
                                        aria-checked={on}
                                        onClick={() => videoBridge.clipLook?.onChange(id)}
                                        className={`!h-14 rounded-md border flex flex-col items-center justify-center gap-1.5 text-[11px] whitespace-nowrap cursor-default ${on ? 'border-slate-500 bg-white/[0.07] text-white' : 'border-edge text-slate-400 hover:text-slate-100 hover:bg-slate-800'}`}
                                      >
                                        <Icon className="w-4 h-4" /> {label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </>
                            )}
                            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Track height</div>
                            {([['Video tracks', videoHeightKeys], ['Audio tracks', audioHeightKeys]] as const).map(([label, keys]) =>
                              keys.length > 0 ? (
                                <label key={label} className="flex flex-col gap-1.5 text-xs text-slate-200">
                                  <span className="flex justify-between">
                                    <span>{label}</span>
                                    <span className="font-mono tabular-nums text-slate-400">×{shareOf(keys).toFixed(1)}</span>
                                  </span>
                                  <input type="range" min={0.5} max={3} step={0.1} value={Math.round(shareOf(keys) * 10) / 10} onChange={(e) => sizeTracks(keys, Number(e.target.value))} aria-label={`Height of the ${label.toLowerCase()}`} className="ve-slider w-full cursor-default" />
                                </label>
                              ) : null
                            )}
                            <button
                              type="button"
                              onClick={() => sizeTracks([...videoHeightKeys, ...audioHeightKeys], 1)}
                              className="h-7 rounded-md border border-edge text-xs text-slate-200 hover:bg-slate-800 cursor-default"
                            >
                              Every track its own size
                            </button>
                            <p className="text-[10.5px] leading-snug text-slate-500">Drag the top edge of a video track or the bottom edge of an audio track, or use Shift + wheel over its head. Double-click an edge: that track's own size.</p>
                          </div>
                        )}
                      </TimelineDisclosure>
                      <span data-track-view className="relative shrink-0 w-[148px]">
                        <Select
                          value={typeof tv.value === 'string' ? tv.value : 'some'}
                          onChange={(v) => (v === 'picked' ? showOnly(keysOfHeads(pickedHeads)) : pickView(v as TrackView))}
                          options={options}
                          ariaLabel="Tracks shown"
                          title={someHidden ? 'Some tracks are out of sight. They still play and are in the MP4' : 'Tracks shown on the timeline'}
                          size="sm"
                          searchable={false}
                          says={someHidden ? kindName : 'All tracks'}
                          saysHint={someHidden ? `${inSight.length} of ${all}` : String(all)}
                          lit={someHidden}
                          className="w-full"
                          menuWidth={250}
                        />
                        {someHidden && (
                          <button
                            type="button"
                            onClick={() => pickView('all')}
                            aria-label="Show every track"
                            title="Show every track"
                            className="absolute right-0 top-0 w-7 h-7 rounded-md grid place-items-center text-indigo-200 hover:bg-white/10 hover:text-white cursor-default"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </span>
                    </>
                  );
                })() : (() => {
                  const anyOpen = groupIds.some((id) => !isFolded(id));
                  return (
                    <button
                      type="button"
                      onClick={() => setFolded(groupIds, anyOpen)}
                      title={anyOpen ? 'Fold every group into one row each' : 'Open every group'}
                      aria-label={anyOpen ? 'Fold every group' : 'Open every group'}
                      className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 cursor-default"
                    >
                      {anyOpen ? <FoldVertical className="w-4 h-4" /> : <UnfoldVertical className="w-4 h-4" />}
                    </button>
                  );
                })()}
              </span>
            )}
        </div>
        <div className={compactVideo ? 'flex items-center justify-center gap-2' : 'contents'}>
        {/* Only what is used all the time: Blade (B) is a key, Redo is in History, the picked line's actions are on its own row. */}
        <div className={'vgroup flex items-center gap-px rounded-[9px] border border-edge bg-slate-950 p-[2px]'} role="group" aria-label="Edit">
          <ToolButton label="Snap" shortcut="N" hint="Edges snap to the original's lines, other lines and the playhead, and a moved line stops at the next one instead of playing over it." pressed={snap} onClick={() => setSnap((v) => !v)}>
            <Magnet className="w-4 h-4" />
          </ToolButton>
          <ToolButton
            label="Ripple"
            shortcut="Shift + drag"
            hint="Moving a line pushes every line after it along too. Off, a line goes where it is dragged: up to its neighbours with Snap on, over them with Snap off."
            pressed={ripple}
            onClick={() => setRipple((v) => !v)}
          >
            <ArrowRightToLine className="w-4 h-4" />
          </ToolButton>
          <ToolButton label="Sound while dragging" shortcut="Shift + S" hint="The dub, the original and the music are heard where the playhead is while it is dragged on the ruler, or moved a frame at a time." pressed={scrubHeard} onClick={() => setScrubSound(!scrubHeard)}>
            <Headphones className="w-4 h-4" />
          </ToolButton>
          {extraTools}
          {compactVideo && (
            // Video edit (Mock A, 2026-12-18): the same button after the edit tools; O stays Out there, as in Resolve.
            <>
              <span aria-hidden="true" className="w-px h-4 bg-slate-700/80 mx-0.5" />
              {swapButton}
            </>
          )}
          {onMarkersChange && !compactVideo && (
            <ToolButton label="Marker" shortcut="Shift + M" hint="Puts a marker at the playhead, as in DaVinci: double-click it for a name, notes, colour and duration, right-click it for its colour; Shift + ↑ ↓ go from marker to marker. Right-click the ruler to put one there. It doesn't change the dub." pressed={false} onClick={() => addMarker()}>
              <Flag className="w-4 h-4" />
            </ToolButton>
          )}
          {backControl}
          {autoFix && (
            <>
              <span aria-hidden="true" className="w-px h-4 bg-slate-700/80 mx-0.5" />
              {autoFix}
            </>
          )}
        </div>
        <span aria-hidden="true" className="w-px h-4 bg-slate-700/80 mx-0.5" />
        <div className={`vgroup flex items-center gap-px rounded-[9px] border border-edge bg-slate-950 p-[2px] ${compactVideo ? '' : 'order-first'}`} role="group" aria-label="Undo and history">
          <button type="button" onClick={act.undo} disabled={undoAt === 0} title={projectHistory?.labels.undo ? `Undo: ${projectHistory.labels.undo} (Ctrl + Z)` : 'Undo (Ctrl + Z)'} aria-label="Undo" className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 cursor-default">
            <Undo2 className="w-4 h-4" />
          </button>
          {projectHistory ? (
            <HistoryMenu history={projectHistory} iconOnly className="[&>button]:border-transparent" />
          ) : (
          <div ref={historyRef} className="relative">
            <button
              type="button"
              onClick={() => setHistoryOpen((v) => !v)}
              aria-expanded={historyOpen}
              aria-haspopup="true"
              title="History: every edit so far. Click a step to go back to it"
              aria-label="History"
              className={`h-8 px-2 rounded-lg flex items-center gap-1.5 text-xs font-medium cursor-default ${historyOpen ? 'bg-slate-800 text-slate-100' : 'text-slate-300 hover:text-white hover:bg-slate-800'}`}
            >
              <History className="w-4 h-4" />
              {history.entries.length > 1 && <span className="font-mono text-[10.5px] text-slate-500 tabular-nums">{history.entries.length - 1}</span>}
              <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
            </button>
            {historyOpen && (
              <div
                className="absolute left-0 top-full z-40 mt-1.5 w-72 rounded-xl border border-slate-700 bg-slate-900 p-1.5 shadow-xl shadow-black/50"
                onKeyDown={(e) => {
                  if (e.key !== 'Escape') return;
                  e.stopPropagation();
                  setHistoryOpen(false);
                  rootRef.current?.focus({ preventScroll: true });
                }}
              >
                <div className="flex items-center justify-between px-1.5 pb-1">
                  <span className="text-[12.5px] font-semibold text-slate-100">History</span>
                  <span className="text-[10.5px] text-slate-500">click a step to go back to it</span>
                </div>
                <ol className="flex flex-col-reverse gap-0.5 max-h-64 overflow-y-auto">
                  {history.entries.map((entry, n) => (
                    <li key={n}>
                      <button
                        type="button"
                        onClick={() => goTo(n)}
                        aria-current={n === history.at ? 'step' : undefined}
                        className={`w-full flex items-center gap-2 text-left rounded-md px-2 py-1 text-[11.5px] cursor-default ${
                          n === history.at ? 'bg-slate-800 text-slate-100' : n > history.at ? 'text-slate-600 hover:text-slate-400' : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                        }`}
                      >
                        <span className="truncate">{entry.label}</span>
                        {n === history.at && <span className="ml-auto shrink-0 text-[10px] text-slate-500">now</span>}
                        {n > history.at && <span className="ml-auto shrink-0 text-[10px]">undone</span>}
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
          )}
        </div>
        </div>
        {!compactVideo && swapButton}
        {!compactVideo && (
          // The whole dub at once, behind one button (Mock B); a picked line has its own in its right-click menu and D / Q.
          <TimelineDisclosure label="Whole dub" icon={<AudioLines className="w-4 h-4 text-slate-400" />} align="start" wide caret>
            {(close) =>
              ([
                ['keep', 'Split at pauses', 'D', ScissorsLineDashed, "Cut every line where it pauses, as REAPER's Dynamic split. Nothing moves, nothing is taken out."],
                ['remove', 'Tighten silences', 'Q', FoldHorizontal, 'Take the long silences out of every line and close the parts up. See what is cut, listen, then apply.'],
              ] as const).map(([mode, label, key, Icon, what]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    close();
                    if (tighten?.settings.silence === mode) closeTighten();
                    else void openPauses(mode, true);
                  }}
                  className="w-full flex items-start gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-slate-800 cursor-default"
                >
                  <Icon className="mt-0.5 w-3.5 h-3.5 shrink-0 text-slate-400" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[12.5px] text-slate-100">{label}…</span>
                    <span className="block text-[11px] leading-snug text-slate-400">{what}</span>
                  </span>
                  {!current && <kbd className="mt-0.5 font-mono text-[10.5px] text-slate-500">{key}</kbd>}
                </button>
              ))
            }
          </TimelineDisclosure>
        )}
        </div>
        {(transport || !compactVideo) && <span className="mx-auto flex items-center">{transport}</span>}
        {/* Top right, where the hand goes for it: the zoom, then Shortcuts, Reset and Done. */}
        <span className="ml-auto flex items-center justify-end gap-2">
          {compactVideo && sizedByHand && (
            <button
              type="button"
              onClick={fitAllTracks}
              title="Every track in sight again: heights, dividers and the timeline's border go back to fitting by themselves"
              aria-label="Fit tracks"
              className={`shrink-0 h-[26px] grid place-items-center rounded-[3px] text-[12px] whitespace-nowrap text-slate-200 hover:bg-white/10 cursor-default ${barTight ? '' : 'px-2'}`}
            >
              {barTight ? <UnfoldVertical className="w-4 h-4" /> : 'Fit tracks'}
            </button>
          )}
          {compactVideo && zoomGroup}
          {!compactVideo && zoomGroup}
          {compactVideo && (
            <>
              <TimelineDisclosure label="More: whole dub, shortcuts, reset" iconOnly icon={<MoreHorizontal className="w-4 h-4" />}>
                {(close) => (
                  <>
                    <div className="px-2 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Whole dub</div>
                    <button type="button" onClick={() => { close(); void openPauses('keep', true); }} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent cursor-default">
                      <ScissorsLineDashed className="w-3.5 h-3.5 text-slate-400" /> <span className="flex-1">Split at pauses</span>
                      {!current && <kbd className="text-[10px] text-slate-400">D</kbd>}
                    </button>
                    <button type="button" onClick={() => { close(); void openPauses('remove', true); }} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent cursor-default">
                      <FoldHorizontal className="w-3.5 h-3.5 text-slate-400" /> <span className="flex-1">Tighten</span>
                      {!current && <kbd className="text-[10px] text-slate-400">Q</kbd>}
                    </button>
                    <div aria-hidden="true" className="my-1 border-t border-edge" />
                    {clipColourItems(close)}
                    {speakerLanes && (
                      <>
                        <div aria-hidden="true" className="my-1 border-t border-edge" />
                        <div className="px-2 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Speakers</div>
                        {([['one', 'One track', 'Every speaker on one Dub track; lines that play together stack'], ['by', 'A track each', 'Each speaker on a track of their own, with its own level, mute and solo']] as const).map(([value, label, hint]) => (
                          <button key={value} type="button" role="menuitemradio" aria-checked={speakerTracks === value} title={hint} onClick={() => { close(); pickSpeakerTracks(value); }} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800 cursor-default">
                            <span className="flex-1">{label}</span>
                            {speakerTracks === value && <Check className="w-3.5 h-3.5 text-violet-300" />}
                          </button>
                        ))}
                      </>
                    )}
                    <div aria-hidden="true" className="my-1 border-t border-edge" />
                    <button type="button" onClick={() => { close(); setShowHelp(true); }} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent cursor-default">
                      <CircleHelp className="w-3.5 h-3.5 text-slate-400" /> <span className="flex-1">Shortcuts</span>
                      <kbd className="text-[10px] text-slate-400">?</kbd>
                    </button>
                    <button
                      type="button"
                      onClick={() => { close(); act.resetAll(); }}
                      disabled={!hasEdits(committed)}
                      title={editedCount > 0 ? `${editedCount} line${editedCount === 1 ? '' : 's'} edited by hand: back to how Sync placed them. Undo brings them back` : 'Nothing edited by hand yet'}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-rose-300 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent cursor-default"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> <span className="flex-1">Reset all timing edits</span>
                    </button>
                  </>
                )}
              </TimelineDisclosure>
            </>
          )}
          {!compactVideo && (
            // Mock E (2026-12-18): Sync links, Shortcuts and Reset all behind ⋯, as Video edit's
            <TimelineDisclosure label="More: sync links, clip colours, shortcuts, reset" iconOnly icon={<MoreHorizontal className="w-4 h-4" />}>
              {(close) => (
                <>
                  <button type="button" role="menuitemcheckbox" aria-checked={syncLinksOn} onClick={() => { close(); toggleSyncLinks(); }} title="A row of lines from where each line starts in the Original to where its dub starts: green on time, amber a little off, red far off. The picked line's link shows without it" className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800 cursor-default">
                    <Spline className="w-3.5 h-3.5 text-slate-400" /> <span className="flex-1">Sync links</span>
                    {syncLinksOn && <Check className="w-3.5 h-3.5 text-indigo-300" />}
                  </button>
                  <div aria-hidden="true" className="my-1 border-t border-edge" />
                  {clipColourItems(close)}
                  <div aria-hidden="true" className="my-1 border-t border-edge" />
                  <button type="button" onClick={() => { close(); setShowHelp(true); }} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800 cursor-default">
                    <CircleHelp className="w-3.5 h-3.5 text-slate-400" /> <span className="flex-1">Shortcuts</span>
                    <kbd className="text-[10px] text-slate-400">?</kbd>
                  </button>
                  <div aria-hidden="true" className="my-1 border-t border-edge" />
                  <button
                    type="button"
                    onClick={() => { close(); act.resetAll(); }}
                    disabled={!hasEdits(committed)}
                    title={editedCount > 0 ? `${editedCount} line${editedCount === 1 ? '' : 's'} edited by hand: back to how Sync placed them. Undo brings them back` : 'Nothing edited by hand yet'}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-rose-300 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent cursor-default"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> <span className="flex-1">Reset all timing edits</span>
                  </button>
                </>
              )}
            </TimelineDisclosure>
          )}
          {/* Whether it is saved is told in the status bar alone: here it pushed the zoom aside (user, 2026-12-31) */}
          {!compactVideo && !bareBar && <button type="button" onClick={onClose} title="Done" aria-label="Done" className={`h-8 ${compactVideo ? 'w-8 justify-center rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white' : 'px-3 rounded-md bg-indigo-500 hover:bg-indigo-400 text-white'} text-xs font-semibold cursor-default flex items-center gap-1.5`}>
            <Check className="w-3.5 h-3.5" />{compactVideo ? null : ' Done'}
          </button>}
        </span>
      </div>

      {/* A track's height being dragged: which track, and how tall against its own size */}
      {heightTip && (
        <span
          aria-live="polite"
          className="fixed z-[80] pointer-events-none whitespace-nowrap rounded-lg border border-slate-600 bg-slate-800 px-2 py-0.5 text-[11.5px] text-slate-100 shadow-lg"
          style={{ left: heightTip.x + 14, top: heightTip.y + 12 }}
        >
          {heightTip.text}
        </span>
      )}
      {/* The lanes. Video edit shares a ruler across independently scrolling picture and sound panes. */}
      {(() => {
        // Video edit: the playhead's timecode, large, in the corner over the heads (as Resolve's).
        // 32 px, not h-8: Compact spacing shrinks h-8 and the length under the timecode ran into the first track.
        // Edit timing too (Mock B, 2026-12-10): the same timecode cell as Video edit.
        const timeCell = (
          <div
            data-timecell
            className={`sticky top-0 z-30 h-[32px] px-3 bg-slate-950 flex items-center ${compactVideo ? 'justify-center' : ''} gap-2 font-mono tabular-nums leading-[1.15] whitespace-nowrap border-b border-edge`}
          >
            {/* The playhead's timecode, large, in the corner over the heads: Video edit and Edit timing alike (Mock E, 2026-12-18) */}
            {(
              <TimecodeField
                time={currentTime}
                isPlaying={isPlaying}
                getLiveTime={getLiveTime}
                offset={zoom.lead}
                onSeek={(t) => {
                  zoom.setFollow(true);
                  onSeek(t);
                }}
                keys={VIDEO_PLAY_KEYS}
                className="text-[20px] leading-none font-medium text-slate-50 tracking-[0.03em]"
              />
            )}
            {/* Mock C: only the timecode, large; the length is under the picture, a speed shows beside it while it is not 1× */}
            {videoBridge?.corner && (videoBridge.corner.back || videoBridge.corner.rate !== 1) && (
              <span className="flex items-center gap-1.5 text-[9.5px] text-slate-500">
                {videoBridge.corner.back ? (
                  <span className="rounded px-1 font-semibold bg-rose-500/20 text-rose-200">◀ {videoBridge.corner.back}×</span>
                ) : videoBridge.corner.rate !== 1 && <span className="rounded px-1 font-semibold bg-violet-500/20 text-violet-200">{videoBridge.corner.rate}×</span>}
              </span>
            )}
          </div>
        );
        /*
         * Resolve's bars across the timeline, in the heads and the lanes alike:
         * one under the subtitle tracks, one between the picture's tracks and the
         * sound's (Video edit only). Both are dragged there: each part scrolls by itself.
         */
        const captionsEndAt = compactVideo ? laneItems.findIndex((item, i) => i > 0 && kindOfItem(laneItems[i - 1]) === 'captions' && kindOfItem(item) !== 'captions') : -1;
        const trackDivider = (key: string) =>
          <div key={key} aria-hidden="true" data-track-divider className="h-[5px] shrink-0 border-y bg-[#3a3a3a] border-black" />;
        const captionItems = laneItems.slice(0, Math.max(0, captionsEndAt));
        const pictureItems = laneItems.slice(Math.max(0, captionsEndAt));
        const headsOf = (items: ExtraItem[]) => (
          <>
          {items.map((item) =>
            'lane' in item ? (
              <React.Fragment key={`lane:${item.lane.key}`}>{extraHead(item.lane)}</React.Fragment>
            ) : (
              <React.Fragment key={`group:${item.group}`}>
                {groupHead(item.group, item.label, item.lanes.length, item.lanes[0].color ?? '#e879f9')}
                {!isFolded(item.group) && item.lanes.map((lane) => extraHead(lane, true))}
              </React.Fragment>
            )
          )}
          </>
        );
        const audioHeads = (
          <>
          {!compactVideo && laneItems.length > 0 && trackDivider('divider:sound')}
          {trackHeadRow('top', topTracks)}
          {!dubFolded && sourceShown && <div className={`border-b border-edge ${compactVideo ? 'relative' : 'sticky top-[32px] z-20 bg-[#212126]'}`} style={{ height: sourceHeight }}>
            {renderTrackHead ? (
              <div data-badge="SRC" {...headProps(SOURCE_ROW_KEY, true)} className="calm-row h-full px-2 flex items-center overflow-hidden">
                {renderTrackHead('source', 'Original', 'bg-cyan-400', <Lock className="w-3 h-3 text-slate-600" aria-label="Locked" />)}
                {clipCountTag(sourceClipCount)}
              </div>
            ) : (
              <div data-badge="SRC" {...headProps(SOURCE_ROW_KEY, true)} className="calm-row h-full px-2 flex items-center gap-1.5 overflow-hidden">
                <span data-calm-dot className="w-2 h-2 rounded-sm bg-cyan-400" /> Original <Lock className="w-3 h-3 text-slate-600 ml-auto" aria-label="Locked" />
                {clipCountTag(sourceClipCount)}
              </div>
            )}
            {heightGrip(SOURCE_ROW_KEY, sourceHeight)}
          </div>}
          {showSyncLinks && !dubFolded && <div className="h-6 px-2 flex items-center text-[10.5px] text-slate-500 border-b border-edge">Sync links</div>}
          {showSyncLinks && !dubFolded && trackDivider('divider:dub')}
          {showSpeakerOverview && !dubFolded && (
            <div className="calm-row relative h-14 px-2 flex items-center border-b border-edge">
              {renderTrackHead ? (
                renderTrackHead('synth', 'All speakers', 'bg-indigo-400')
              ) : (
                <span className="flex items-center gap-1.5">
                  <span data-calm-dot className="w-2 h-2 rounded-sm bg-indigo-400" /> All speakers
                </span>
              )}
              <button
                type="button"
                onClick={() => pickSpeakerTracks('one')}
                title="Every speaker on one Dub track: lines that play together stack"
                className="absolute right-1 top-0.5 rounded px-1 text-[10px] text-slate-500 hover:text-slate-200 hover:bg-slate-800 cursor-default"
              >
                One track
              </button>
              {clipsByLine && <span className="absolute right-1 bottom-0.5">{dubColourSwitch}</span>}
            </div>
          )}
          {trackHeadRow('mid', midTracks)}
          <div className={`relative flex flex-col ${lanesHeight > 0 ? 'border-b border-edge' : ''}`} style={{ height: lanesHeight }}>
          {trackDropLine?.group === 'main' && (
            <span aria-hidden="true" className="absolute left-0 right-0 z-30 h-0.5 -mt-px bg-indigo-400 pointer-events-none" style={{ top: trackDropLine.top }} />
          )}
          {dubFolded ? null : speakerLanes && oneTrack ? (
            <div className="flex flex-col" {...headProps(DUB_LOCK)}>
              {/* One Dub track: the whole dub's level, mute and solo; who speaks, by colour; a track each on a click */}
              {soundShown('') && <div data-badge="A1" className="calm-row px-2 py-1 flex flex-col justify-center gap-1 overflow-hidden" style={{ height: laneHeights[laneIndex.get('') ?? 0] }}>
                {renderTrackHead ? (
                  renderTrackHead('synth', `${targetLanguage} dub`, 'bg-indigo-400', lockButton(DUB_LOCK))
                ) : (
                  <span className="flex items-center gap-1.5">
                    <span data-calm-dot className="w-2 h-2 rounded-sm bg-indigo-400" /> <span className="truncate">{targetLanguage} dub</span>
                    {lockButton(DUB_LOCK)}
                  </span>
                )}
                {speakerNames.length > 1 ? (
                  <DubSpeakers
                    names={speakerNames}
                    colors={speakerLanes.colors}
                    monitor={speakerLanes.monitor}
                    silenced={silencedLanes}
                    lines={speakerLines}
                    clips={dubClipCount}
                    onMonitor={speakerLanes.onMonitor}
                    onTrackEach={() => pickSpeakerTracks('by')}
                    foot={clipsByLine ? dubColourSwitch : undefined}
                  />
                ) : (
                  clipCountTag(dubClipCount)
                )}
              </div>}
              {soundShown(ORIGINAL_SPEAKER) && <SpeakerLaneHead
                badge="A2"
                height={laneHeights[laneIndex.get(ORIGINAL_SPEAKER) ?? 0]}
                name={ORIGINAL_SPEAKER}
                lanes={speakerLanes}
                lines={chunks.filter((c) => c.lane === ORIGINAL_SPEAKER && !c.part.muted).length}
                heard={!silencedLanes.has(ORIGINAL_SPEAKER)}
                live={live}
              />}
            </div>
          ) : speakerLanes ? (
            <div className="flex flex-col" {...headProps(DUB_LOCK)}>
              {baseLanes.map((name, k) => soundShown(name) && (
                <SpeakerLaneHead
                  key={name}
                  badge={`A${k + 1}`}
                  height={laneHeights[laneIndex.get(name) ?? 0]}
                  name={name}
                  lanes={speakerLanes}
                  lines={chunks.filter((c) => c.lane === name && !c.part.muted).length}
                  heard={!silencedLanes.has(name)}
                  live={live}
                  lock={lockButton(DUB_LOCK)}
                />
              ))}
            </div>
          ) : !soundShown('') ? null : renderTrackHead ? (
            <div
              data-badge="A1"
              className="calm-row px-2 flex items-center overflow-hidden"
              style={{ height: laneHeights[laneIndex.get('') ?? 0] }}
              {...headProps(DUB_LOCK)}
            >
              {renderTrackHead('synth', `${targetLanguage} dub`, 'bg-indigo-400', lockButton(DUB_LOCK))}
              {clipCountTag(dubClipCount)}
            </div>
          ) : (
            <div
              data-badge="A1"
              className="calm-row px-2 flex items-center gap-1.5 overflow-hidden"
              style={{ height: laneHeights[laneIndex.get('') ?? 0] }}
              {...headProps(DUB_LOCK)}
            >
              <span data-calm-dot className="w-2 h-2 rounded-sm bg-indigo-400" /> <span className="truncate">{targetLanguage} dub</span>
                    {lockButton(DUB_LOCK)}
              {clipCountTag(dubClipCount)}
            </div>
          )}
          {/* Tracks of outside audio under the dub */}
          {bottomTracks.filter((track) => soundShown(trackLane(track.id))).map(trackHeadFor)}
          {laneGrips('main')}
          </div>
          </>
        );
        const ruler = (
          <div
            className="sticky top-0 z-30 h-[32px] bg-slate-950 px-0 border-b border-edge"
            onContextMenu={onMarkersChange ? (e) => (e.preventDefault(), addMarker(clamp(timeAt(e.clientX), zoom.start, zoom.extent))) : undefined}
            title={onMarkersChange ? 'Click to move the playhead · right-click to put a marker here' : undefined}
          >
            <TimelineRuler zoom={zoom} marks timecode onSeek={(t) => onSeek(clamp(t, zoom.start, zoom.extent))} />
            {beats.marks.length > 0 && <BeatLine marks={beats.marks} zoom={zoom} ahead={ahead} behind={behind} low={Boolean(videoBridge?.cache?.length)} />}
            {videoBridge?.cache && videoBridge.cache.length > 0 && <CacheLine spans={videoBridge.cache} zoom={zoom} ahead={ahead} behind={behind} />}
            {onMarkersChange && (
              <div ref={zoom.strip} className="absolute inset-0 pointer-events-none">
                <MarkerFlags
                  markers={markers}
                  onChange={onMarkersChange}
                  windowStart={windowStart}
                  windowSeconds={windowSeconds}
                  ahead={ahead}
                  behind={behind}
                  total={zoom.extent}
                  editingId={editingMarker}
                  onEditingChange={setEditingMarker}
                  onSeek={onSeek}
                />
              </div>
            )}
            {/* Video edit: the playhead's red flag in the ruler itself, as Resolve, so it stays in sight over the sticky ruler */}
            {/* A pixel over the ruler's own bottom line, so the playhead goes on into the tracks unbroken (user, 2026-12-22) */}
            <Playhead ref={playheadRef(2)} cap className="z-10 -bottom-px" />
          </div>
        );
        const markerLines = () => (
          <div ref={zoom.strip} className="absolute inset-0 z-10 pointer-events-none">
            <MarkerLines markers={markers} windowStart={windowStart} windowSeconds={windowSeconds} ahead={ahead} behind={behind} />
          </div>
        );
        const rowsOf = (items: ExtraItem[]) => (
          <>
          {/* Lanes given from outside (Video edit: the video, the captions), on this clock; a group folds into one row */}
          {items.flatMap((item): ({ strip: { group: string; label: string; lanes: ExtraLane[] } } | { row: ExtraLane })[] =>
            'lane' in item ? [{ row: item.lane }] : [{ strip: item }, ...(isFolded(item.group) ? [] : item.lanes.map((row) => ({ row })))]
          ).map((entry) => 'strip' in entry ? groupStrip(entry.strip.group, entry.strip.label, entry.strip.lanes.map((l) => (l.bars ?? []).map((b) => ({ ...b, color: withAlpha(l.color ?? '#e879f9', 0.8), pick: b.id && l.onPickBar ? () => l.onPickBar?.(b.id!) : undefined })))) : ((lane) => (
            <div
              key={lane.key}
              data-lane-key={lane.key}
              data-video-drop={lane.fileDrop}
              data-video-track={lane.videoTrack}
              data-lane-row
              data-thin={(compactVideo && extraHeight(lane) < 32) || undefined}
              className="relative border-b border-edge bg-slate-950/40 overflow-hidden"
              style={{ height: extraHeight(lane) }}
              title={
                [lane.pick && videoMarquee ? 'Drag over empty lane to pick what the box covers (Ctrl adds to what is picked)' : '', lane.onEmptyDoubleClick ? 'Double-click an empty spot to generate a picture or video there (Shift + G at the playhead)' : '']
                  .filter(Boolean)
                  .join(' · ') || undefined
              }
              onDoubleClick={
                lane.onEmptyDoubleClick
                  ? (e) => {
                      if ((e.target as Element).closest?.('[data-no-gap], button')) return;
                      lane.onEmptyDoubleClick?.(timeAt(e.clientX));
                    }
                  : undefined
              }
              onPointerDown={lane.pick ? startVideoBox : undefined}
              onPointerMove={lane.pick ? moveVideoBox : undefined}
              onPointerUp={lane.pick ? endVideoBox : undefined}
              onPointerCancel={
                lane.pick
                  ? () => {
                      videoBox.current = null;
                      setVideoBand(null);
                    }
                  : undefined
              }
            >
              <div ref={zoom.strip} className="absolute inset-0">
                {lane.render({ pct, windowStart, windowSeconds, ahead, behind, onScreen, timeAt, dubHueAt, far: laneFar })}
                {lane.fileDrop === 'video' && fileDrop?.video && (fileDrop.videoTrack === undefined ? lane.videoTrack !== 1 : fileDrop.videoTrack === lane.videoTrack) && (
                  <>
                    <span aria-hidden="true" className="absolute inset-0 z-20 pointer-events-none border border-violet-400 bg-violet-400/15" />
                    {onScreen(fileDrop.at, fileDrop.at) && (
                      <span aria-hidden="true" className="absolute inset-y-0 z-30 border-l-2 border-violet-300 pointer-events-none" style={{ left: `${pct(fileDrop.at)}%` }} />
                    )}
                  </>
                )}
              </div>
            </div>
          ))(entry.row))}
          </>
        );
        const audioRows = (
          <>
          {!compactVideo && laneItems.length > 0 && trackDivider('divider:sound')}
          {/* Tracks above the Original */}
          {laneRow('top')}


          {/* Original: a click seeks, a drag picks a stretch to put on the dub */}
          {!dubFolded && sourceShown && <div
            ref={originalRowRef}
            data-lane-row
            className={`border-b border-edge overflow-hidden cursor-default touch-none ${compactVideo ? 'relative bg-slate-950/50' : 'sticky top-[32px] z-[24] bg-[#111114]'}`}
            style={{ height: sourceHeight }}
            title="Drag across the original to pick a stretch, then drag it down onto the dub"
            onPointerDown={onOriginalPointerDown}
            onPointerMove={onOriginalPointerMove}
            onPointerUp={onOriginalPointerUp}
            onPointerCancel={onOriginalPointerCancel}
          >
            <div ref={zoom.strip} className="absolute inset-0">
            <div className="absolute top-0 bottom-0" style={{ left: `${(-behind / windowSeconds) * 100}%`, width: `${((behind + windowSeconds + ahead) / windowSeconds) * 100}%` }}>
              {farView.far ? (
                <PassageLane parts={originalParts} view={farView} tone={clipsByLine ? TRACK_TONES.original : GREEN_TONE} data={lanePeaks} gapColor="rgba(139, 142, 152, 0.5)" from={windowStart - behind} span={behind + windowSeconds + ahead} band={bandOf(sourceHeight - 6)} />
              ) : (
                <WindowWaveform data={lanePeaks} from={windowStart - behind} span={behind + windowSeconds + ahead} spans={originalSpans} className="text-slate-500/50" look="clips" bright band foot={bandOf(sourceHeight - 6) > 0} />
              )}
            </div>
            {videoBridge?.sourceOver?.({ pct, windowStart, windowSeconds, ahead, behind, onScreen, timeAt, dubHueAt })}
            {videoBridge?.busLines && (
              <TrackVolumeLine
                name="Original"
                line={videoBridge.busLines.original}
                editing={linesOn && !blade && !rangeTool}
                onChange={(line) => videoBridge.busLines!.onChange('original', line)}
                pct={pct}
                timeAt={timeAt}
                from={windowStart - behind}
                to={windowStart + windowSeconds + ahead}
                style={{ top: 0 }}
                height={sourceHeight}
              />
            )}
            {/* The picked piece of V1 has its sound with it (Mock A, 2026-12-24). */}
            {videoBridge?.pickedV1 && onScreen(videoBridge.pickedV1.start, videoBridge.pickedV1.end) && (
              <span
                aria-hidden="true"
                data-v1-sound=""
                className="absolute top-0 bottom-0 z-[5] rounded-[3px] ring-2 ring-inset ring-amber-300/80 pointer-events-none"
                style={{ left: `${pct(videoBridge.pickedV1.start)}%`, width: `${pct(videoBridge.pickedV1.end) - pct(videoBridge.pickedV1.start)}%` }}
              />
            )}
            {/* Edit timing (Mock B, 2026-12-19): the picked dub line's own stretch of the Original, outlined, so the pair reads as one without a colour per line */}
            {!compactVideo && pickedPair && onScreen(pickedPair.unit.srcStart, pickedPair.unit.srcEnd) && (
              <span
                aria-hidden="true"
                className="absolute top-px bottom-px rounded-[1px] ring-1 ring-inset ring-white/60 pointer-events-none"
                style={{ left: `${pct(pickedPair.unit.srcStart)}%`, width: `${((pickedPair.unit.srcEnd - pickedPair.unit.srcStart) / windowSeconds) * 100}%` }}
              />
            )}
            {pick && onScreen(pick.from, pick.to) && (
              <span
                className="absolute top-0 bottom-0 z-10 border-x-2 border-cyan-300 bg-cyan-300/15"
                style={{ left: `${pct(pick.from)}%`, width: `${((pick.to - pick.from) / windowSeconds) * 100}%` }}
              >
                <span className="absolute left-1 bottom-0.5 whitespace-nowrap rounded bg-slate-950/80 px-1 font-mono text-[10px] text-cyan-200 pointer-events-none">
                  {(pick.to - pick.from).toFixed(2)} s · drag onto the dub
                </span>
              </span>
            )}
            {!farView.far && bandOf(sourceHeight - 6) > 0 && originalClips.map(({ key, n, from, to, text }) =>
              onScreen(from, to) ? (
                // Video edit and Edit timing (Mock D/E): the name in the band at the foot, number · what is said, cut off with …
                <span
                  key={key}
                  className="absolute bottom-px h-[16px] ml-px flex items-center text-[11px] font-medium leading-[16px] text-white/90 pointer-events-none px-1.5 overflow-hidden"
                  style={{ left: `${pct(from)}%`, width: `${((to - from) / windowSeconds) * 100}%` }}
                >
                  {/* The Original says the source words, never the dub's */}
                  <span className="truncate">{text ? `${n + 1} · ${text}` : n + 1}</span>
                </span>
              ) : null
            )}
            </div>
          </div>}

          {/* Sync links */}
          {showSyncLinks && !dubFolded && <div className="relative h-6 border-b border-edge overflow-hidden" onPointerDown={unpickOnBlank(false)}>
            <svg ref={zoom.strip} viewBox="0 0 100 24" preserveAspectRatio="none" overflow="visible" className="absolute inset-0 w-full h-full" aria-hidden="true">
              {spoken.map((unit) => {
                const { color } = landing(unit, tolerance);
                const chosen = current?.key === unit.key;
                return (
                  <line
                    key={unit.key}
                    x1={pct(unit.srcStart)}
                    y1={0}
                    x2={pct(unit.placedStart as number)}
                    y2={24}
                    stroke={color}
                    strokeWidth={chosen ? 2.2 : 1.2}
                    vectorEffect="non-scaling-stroke"
                  />
                );
              })}
            </svg>
          </div>}
          {showSyncLinks && !dubFolded && trackDivider('divider:dub')}

          {/* With several speakers: every speaker's lines in one row, to see who talks when and where they overlap */}
          {showSpeakerOverview && !dubFolded && (
            <div className="relative h-14 border-b border-edge bg-slate-950/40 overflow-hidden" aria-hidden="true">
              <div ref={zoom.strip} className="absolute inset-0">
              {visible.filter((chunk) => !chunk.file).map((chunk) => {
                const row = 44 / baseLanes.length;
                return (
                  <span
                    key={chunk.part.id}
                    className="absolute rounded-sm"
                    style={{
                      left: `${pct(chunk.part.start)}%`,
                      width: `${Math.max(0.15, (partLength(chunk.part) / windowSeconds) * 100)}%`,
                      top: 6 + laneOfChunk(chunk) * row,
                      height: Math.max(2, row - 1),
                      // From afar who speaks, near which line it is, as the lanes under it.
                      background: withAlpha(mixHex(speakerLanes?.colors[chunk.lane] ?? laneHue(chunk), laneHue(chunk), farView.near), chunk.part.muted || silencedLanes.has(chunk.lane) ? 0.2 : 0.75),
                    }}
                  />
                );
              })}
              </div>
            </div>
          )}

          {/* Tracks above the dub */}
          {laneRow('mid')}

          {trimSeen && <TrimTip {...trimSeen.told} />}
          {hud && (
            <div className="relative z-30 h-0 pointer-events-none">
              <span
                aria-live="polite"
                className="absolute top-2 rounded-md border border-slate-700 bg-slate-950/95 px-2 py-1 font-mono text-[11px] text-slate-100 whitespace-nowrap"
                style={{ left: hud.x }}
              >
                {hud.text}
                {drag.current?.zone === 'move' && draggedOver.length > 0 && <span className="text-rose-300"> · over {draggedOver.join(', ')}</span>}
              </span>
            </div>
          )}

          {/* Edit timing (Mock B): the picked line's sync link only, from its start in the Original down to where its dub starts */}
          {pickedLink && (
            <div className="relative z-[24] h-0 pointer-events-none" aria-hidden="true">
              <div ref={zoom.strip} className="absolute inset-x-0 top-0 h-0">
                <svg
                  viewBox={`0 0 100 ${pickedLink.height}`}
                  preserveAspectRatio="none"
                  overflow="visible"
                  className="absolute left-0 w-full"
                  style={{ top: -9, height: pickedLink.height }}
                >
                  <line x1={pct(pickedLink.from)} y1={0} x2={pct(pickedLink.to)} y2={pickedLink.height} stroke="white" strokeWidth={1.5} strokeDasharray="3 2" vectorEffect="non-scaling-stroke" />
                </svg>
              </div>
            </div>
          )}

          {/* The dub, editable, with the tracks under it */}
          {laneRow('main')}

          {fadeGuide && (drag.current?.zone === 'fadeIn' || drag.current?.zone === 'fadeOut') && (
            <div ref={zoom.strip} className="absolute inset-0 z-20 pointer-events-none">
              <span
                aria-hidden="true"
                className="absolute top-0 bottom-0 w-px"
                style={{ left: `${pct(fadeGuide.at)}%`, background: 'rgba(255,255,255,0.35)' }}
              />
            </div>
          )}
          {snapLine !== null && (
            <div ref={zoom.strip} className="absolute inset-0 z-20 pointer-events-none">
              <span aria-hidden="true" className="absolute top-0 bottom-0 border-l border-dashed border-amber-300" style={{ left: `${pct(snapLine)}%` }} />
            </div>
          )}
          {/* Files dragged over the timeline: where they go, said in a line, and the room for a new track under the lanes */}
          {(fileDrop || importing) && (
            <>
              {fileDrop && !fileDrop.video && !fileDrop.track && laneRef.current && (
                <div
                  aria-hidden="true"
                  className="absolute left-0 right-0 bottom-0 z-30 pointer-events-none border-2 border-dashed border-indigo-400/80 bg-indigo-400/10 flex items-center justify-center text-[11.5px] font-medium text-indigo-100"
                  style={{ top: laneRef.current.offsetTop + laneRef.current.offsetHeight }}
                >
                  New track
                </div>
              )}
              <span
                aria-live="polite"
                className="absolute z-40 left-2 top-7 flex items-center gap-1.5 text-[11.5px] rounded-md px-2.5 py-1.5 bg-slate-800 border border-slate-500 text-slate-100 shadow-xl pointer-events-none"
              >
                {importing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-300" /> Reading {importing}…
                  </>
                ) : fileDrop ? (
                  <>
                    <FileAudio className="w-3.5 h-3.5 text-indigo-300" />
                    {fileDrop.video ? (fileDrop.videoTrack ? `On V${fileDrop.videoTrack}${fileDrop.videoTrack === 1 ? ', over the video' : fileDrop.over?.on ? ', a new track' : ''}` : 'On the first free video track') : fileDrop.track ? `On ${trackById.get(fileDrop.track)?.name ?? 'the track'}` : 'On a new track'}
                    <span className="text-slate-400">
                      · at {formatTime(fileDrop.at)}
                      {fileDrop.snapped ? ` (${fileDrop.snapped})` : ''}
                    </span>
                  </>
                ) : null}
              </span>
            </>
          )}
          </>
        );
        if (!compactVideo) {
          return (
            <div className="flex-1 min-h-0 flex" style={{ minHeight: Math.min(fill.base || LANES_KEEP_PX, LANES_KEEP_PX) }}>
            <div
              ref={fillBoxRef}
              // With more tracks than it holds it scrolls, over the names; the ruler and the Original stay in sight (2026-12-26).
              className="flex-1 min-w-0 overflow-x-hidden overflow-y-auto overscroll-contain et-lanes bg-slate-900/50"
              // Sized by the window, not by the tracks in it: else the height they took would keep the panel from shrinking.
              // The heads' grey runs on down the names column under the last track, as DaVinci's (Mock B, 2026-12-19).
              style={{
                contain: fill.base ? 'size' : undefined,
                backgroundImage: (() => {
                  const w = headCols.includes('12.5rem') ? '12.5rem' : '5.5rem';
                  return `linear-gradient(90deg, #212126 0 calc(${w} - 1px), #090909 calc(${w} - 1px) ${w}, transparent ${w})`;
                })(),
              }}
              onPointerDown={unpickOnBlank(true)}
            >
            <div ref={fillGridRef} className={`grid ${headCols} pro-heads et-heads overflow-clip`} onPointerDown={unpickOnBlank(true)}>
              <div className="ve-heads flex flex-col text-[11px] text-slate-400 border-r border-edge">
                {timeCell}
                {headsOf(laneItems)}
                {audioHeads}
              </div>
        <div
          ref={zoom.lanesRef}
          className="relative min-w-0 select-none"
          style={{ overflowX: 'clip' }}
          onPointerDownCapture={edgeScrollDown}
          onWheel={wheelScroll(windowSeconds, (s) => zoom.smoothScrollTo(zoom.viewStart() + s))}
        >
                <TimelineGrid zoom={zoom} className="inset-x-0 top-[32px] bottom-0" />
                {ruler}
                {markerLines()}
                {rowsOf(laneItems)}
                {audioRows}
                <Playhead ref={playheadRef(0)} className="z-[25]" />
              </div>
            </div>
            </div>
            {mixer && <AudioMixer strips={mixStrips} isPlaying={isPlaying} getMain={mixer.getMain} />}
            </div>
          );
        }
        const pan = wheelScroll(windowSeconds, (s) => zoom.smoothScrollTo(zoom.viewStart() + s));
        const grid = `grid ${headCols} pro-heads`;
        const heads = 've-heads flex flex-col text-[11px] text-slate-400 border-r border-edge';
        const pane = 'min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain custom-scrollbar [scrollbar-gutter:stable]';
        const split = laneItems.length > 0;
        /** No sound track in sight: the picture's take it all. */
        const noSound = tv !== undefined && !sourceShown && soundSig === '' && !laneNames.some(soundShown);
        const hasCaptions = captionItems.length > 0;
        return (
          <div
            ref={splitBoxRef}
            className={`relative min-h-0 flex-auto flex flex-col rounded-xl border border-edge bg-slate-900/50 overflow-hidden ${blade ? 'blade-on' : ''}`}
            // Over a cut, where a drag moves it, the Blade shows that.
            style={blade ? ({ '--blade-cursor': overCut ? ROLL_CURSOR : BLADE_CURSOR } as React.CSSProperties) : undefined}
            onPointerDown={unpickOnBlank(true)}
            onPointerDownCapture={(e) => {
              if (videoBridge?.held && e.button === 0 && !(e.target as Element).closest('[data-held-after]')) videoBridge.held.onClear();
              if (blade) pointBlade(e);
              if (blade && e.button === 0 && e.shiftKey && videoBridge?.cutAll && videoBridge.bladeT?.current != null && !(e.target as Element).closest('[role="separator"], button')) {
                e.stopPropagation();
                e.preventDefault();
                videoBridge.cutAll(videoBridge.bladeT.current);
                return;
              }
              edgeScrollDown(e);
            }}
            onPointerMove={blade ? pointBlade : undefined}
            onPointerLeave={() => setBladeAt(null)}
          >
            {bladeLine()}
            {/* A video or picture dragged over the tracks: above the top one it makes a new one, as DaVinci's. */}
            {fileDrop?.over && (
              <div
                data-new-track={fileDrop.over.on ? 'on' : 'off'}
                aria-hidden="true"
                className={`absolute right-0 z-[46] h-[26px] -mt-[26px] flex items-center px-2.5 rounded-[3px] border border-dashed text-[11.5px] font-medium whitespace-nowrap pointer-events-none ${fileDrop.over.on ? 'border-violet-200 bg-violet-600 text-white' : 'border-violet-400/60 bg-[#1a1526]/90 text-violet-200'}`}
                style={{ top: fileDrop.over.top, left: fileDrop.over.left }}
              >
                New track · V{fileDrop.over.track}
                {fileDrop.over.x !== null && <span className="absolute inset-y-0 w-[2px] bg-white" style={{ left: fileDrop.over.x }} />}
              </div>
            )}
            {videoBand && (
              <span
                aria-hidden="true"
                className="absolute z-40 pointer-events-none rounded-[2px] border border-sky-300/90 bg-sky-400/15"
                style={{ left: videoBand.left, top: videoBand.top, width: videoBand.width, height: videoBand.height }}
              />
            )}
            <div className={`${grid} shrink-0 overflow-hidden custom-scrollbar [scrollbar-gutter:stable]`}>
              <div className={heads}>{timeCell}</div>
              <div data-clock-wheel className="relative min-w-0 select-none overflow-clip" onWheel={pan}>{ruler}</div>
            </div>
            <div
              ref={tracksBox}
              className={`relative grid min-h-0 ${fitNow && !roomGiven?.dragged ? 'shrink-0' : 'flex-auto'}`}
              style={{
                gridTemplateRows: !split ? '0px 0px minmax(0,1fr)' : noSound ? 'minmax(0,1fr) 0px 0px' : fitNow ? `${dividerNow}px ${DIVIDER_PX}px minmax(0,1fr)` : `minmax(0,1fr) ${DIVIDER_PX}px minmax(0,1fr)`,
                ...(fitNow && !roomGiven?.dragged && { height: fitNow.room }),
              }}
            >
              {/* Everything after a time held together (Y): one block over every track. */}
              {videoBridge?.held && (
                <div className={`grid ${headCols} absolute inset-0 z-[40] overflow-hidden custom-scrollbar [scrollbar-gutter:stable] pointer-events-none`} onWheel={pan}>
                  <span />
                  <div className="relative min-w-0 overflow-clip">
                    <div ref={zoom.strip} className="absolute inset-0">
                      <HeldAfter clock={{ pct, windowStart, windowSeconds, ahead, behind, onScreen, timeAt, dubHueAt }} held={videoBridge.held} />
                    </div>
                  </div>
                </div>
              )}
              {videoBridge?.trimLine && (
                <div className={`grid ${headCols} absolute inset-0 z-[41] overflow-hidden custom-scrollbar [scrollbar-gutter:stable] pointer-events-none`}>
                  <span />
                  <div className="relative min-w-0 overflow-clip">
                    <div ref={zoom.strip} className="absolute inset-0">
                      <TrimLine store={videoBridge.trimLine} clock={{ pct, windowStart, windowSeconds, ahead, behind, onScreen, timeAt, dubHueAt }} />
                    </div>
                  </div>
                </div>
              )}
              {videoBridge?.foot && (
                <div className={`grid ${headCols} absolute inset-0 z-[39] overflow-hidden custom-scrollbar [scrollbar-gutter:stable] pointer-events-none`}>
                  <span />
                  <div className="relative min-w-0 overflow-clip">
                    <div ref={zoom.strip} className="absolute inset-0">{videoBridge.foot.over({ pct, windowStart, windowSeconds, ahead, behind, onScreen, timeAt, dubHueAt })}</div>
                  </div>
                </div>
              )}
              {/* The picture's area: the subtitles' part over its divider, then the video tracks. Until the divider is dragged, the free room is over the subtitles. */}
              <div className="min-h-0 flex flex-col">
                {hasCaptions && (
                  <>
                    <div
                      ref={captionsPartRef}
                      data-track-pane="captions"
                      className={`${pane} flex flex-col-reverse`}
                      style={{
                        flex: captionsPx === null ? '1 0 auto' : `0 1 ${captionsPx}px`,
                        minHeight: MIN_CAPTIONS_PART_PX,
                        maxHeight: `calc(100% - ${5 + MIN_PICTURE_PART_PX}px)`,
                      }}
                    >
                      <div className={`${grid} shrink-0 min-h-full`}>
                        <div className={`${heads} justify-end`} onWheel={wheelHeight}>{headsOf(captionItems)}</div>
                        <div data-clock-wheel className="relative min-w-0 select-none overflow-clip" onWheel={pan}>
                          <TimelineGrid zoom={zoom} />
                          <div className="relative flex flex-col justify-end min-h-full">{rowsOf(captionItems)}</div>
                          {markerLines()}
                          <Playhead ref={playheadRef(4)} className="z-[25]" />
                        </div>
                      </div>
                    </div>
                    <div
                      data-track-divider
                      role="separator"
                      aria-label="Subtitle and video track space"
                      aria-orientation="horizontal"
                      tabIndex={0}
                      title="Drag to give the subtitle or the video tracks more room / double-click: back to its place"
                      className="relative z-10 h-[5px] shrink-0 cursor-ns-resize select-none touch-none bg-[#3a3a3a] border-y border-black focus:outline-none"
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.preventDefault();
                        e.currentTarget.focus({ preventScroll: true });
                        e.currentTarget.setPointerCapture(e.pointerId);
                        captionsDrag.current = { y: e.clientY, from: captionsPartRef.current?.offsetHeight ?? 0 };
                      }}
                      onPointerMove={(e) => {
                        const drag = captionsDrag.current;
                        if (drag && e.clientY !== drag.y && e.currentTarget.hasPointerCapture(e.pointerId)) resizeCaptions(drag.from + e.clientY - drag.y);
                      }}
                      onLostPointerCapture={() => { captionsDrag.current = null; }}
                      onDoubleClick={() => resizeCaptions(null)}
                      onKeyDown={(e) => {
                        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                        e.preventDefault();
                        e.stopPropagation();
                        resizeCaptions((captionsPartRef.current?.offsetHeight ?? 0) + (e.key === 'ArrowUp' ? -8 : 8));
                      }}
                    >
                      {/* A taller unseen strip keeps it easy to grab, and the playhead goes on over it, as on the one below. */}
                      <span aria-hidden="true" className="absolute inset-x-0 -top-1 -bottom-1 z-10" />
                      <span aria-hidden="true" className={`grid ${headCols} absolute inset-x-0 -inset-y-px overflow-hidden custom-scrollbar [scrollbar-gutter:stable] pointer-events-none`}>
                        <span />
                        <span className="relative min-w-0">
                          <Playhead ref={playheadRef(5)} />
                        </span>
                      </span>
                    </div>
                  </>
                )}
              {/* Reverse only the scroll container so zero stays against the divider. */}
              <div
                data-track-pane="video"
                className={`${pane} flex flex-col-reverse`}
                style={{ flex: hasCaptions && captionsPx === null ? '0 1 auto' : '1 1 0%', minHeight: hasCaptions ? MIN_PICTURE_PART_PX : undefined }}
              >
                <div className={`${grid} shrink-0 min-h-full`}>
                  <div className={`${heads} justify-end`} onWheel={wheelHeight}>{headsOf(pictureItems)}</div>
                  <div ref={zoom.lanesRef} className="relative min-w-0 select-none overflow-clip" onWheel={pan}>
                    <TimelineGrid zoom={zoom} />
                    <div className="relative flex flex-col justify-end min-h-full">{rowsOf(pictureItems)}</div>
                    {markerLines()}
                    <Playhead ref={playheadRef(0)} className="z-[25]" />
                  </div>
                </div>
              </div>
              </div>
              <div
                role="separator"
                aria-label="Video and audio track space"
                aria-orientation="horizontal"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={splitRoom > 0 ? Math.round((dividerNow / splitRoom) * 100) : 50}
                tabIndex={split && !noSound ? 0 : -1}
                title="Drag to give the picture's or the sound's tracks more room / double-click: back to its place"
                className={split && !noSound ? 'relative cursor-ns-resize select-none touch-none bg-[#3a3a3a] border-y border-black focus:outline-none' : 'invisible'}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  e.currentTarget.focus({ preventScroll: true });
                  e.currentTarget.setPointerCapture(e.pointerId);
                  splitDrag.current = { y: e.clientY, from: dividerNow - splitAuto };
                }}
                onPointerMove={(e) => {
                  const drag = splitDrag.current;
                  if (drag && e.currentTarget.hasPointerCapture(e.pointerId)) setSplitMoved(drag.from + e.clientY - drag.y);
                }}
                onLostPointerCapture={() => {
                  splitDrag.current = null;
                  if (splitMoved !== null) keepSplit(splitMoved);
                }}
                onDoubleClick={() => keepSplit(0)}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                  e.preventDefault();
                  e.stopPropagation();
                  keepSplit(dividerNow - splitAuto + (e.key === 'ArrowUp' ? -12 : 12));
                }}
              >
                {/* As DaVinci's (measured 2026-12-19): a black line, 3 px grey, a black line, no grip; a taller unseen strip keeps it easy to grab. */}
                <span aria-hidden="true" className="absolute inset-x-0 -top-1 -bottom-1 z-10" />
                {/* The playhead over the split too: one line from the ruler to the last track (user, 2026-12-22). In the lanes' own column, its scrollbar's room kept. */}
                {split && !noSound && (
                  <span aria-hidden="true" className={`grid ${headCols} absolute inset-x-0 -inset-y-px overflow-hidden custom-scrollbar [scrollbar-gutter:stable] pointer-events-none`}>
                    <span />
                    <span className="relative min-w-0">
                      <Playhead ref={playheadRef(3)} />
                    </span>
                  </span>
                )}
              </div>
              <div data-track-pane="audio" className={pane}>
                <div className={`${grid} min-h-full`} style={videoBridge?.foot ? { paddingBottom: videoBridge.foot.height(windowSeconds) } : undefined}>
                  <div className={heads} onWheel={wheelHeight}>{audioHeads}</div>
                  <div data-clock-wheel className="relative min-w-0 select-none overflow-clip" onWheel={pan}>
                    <TimelineGrid zoom={zoom} />
                    {markerLines()}
                    {audioRows}
                    <Playhead ref={playheadRef(1)} className="z-[25]" />
                  </div>
                </div>
              </div>
            </div>
            {/* An AI app's track, over the foot of the tracks: it comes and goes and grows by itself, so it takes no room and moves none of them
                (2026-12-31). Only its chips catch the pointer; the tracks scroll clear of it. */}
            {videoBridge?.foot && (
              <div data-ai-ui="" data-ai-lane="" className={`grid ${headCols} absolute inset-x-0 bottom-0 z-[38] overflow-hidden custom-scrollbar [scrollbar-gutter:stable] pointer-events-none`} style={{ height: videoBridge.foot.height(windowSeconds) }}>
                <span />
                <div className="relative min-w-0 overflow-clip bg-[#e08a6a]/[0.06] border-t border-[#e08a6a]/40">
                  <div ref={zoom.strip} className="absolute inset-0 [&_[data-ai-chip]]:pointer-events-auto">{videoBridge.foot.render({ pct, windowStart, windowSeconds, ahead, behind, onScreen, timeAt, dubHueAt })}</div>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* A plain scrollbar under the lanes, for scrolling only (Audio edit and Video edit alike) */}
      {(
        <div className={`grid ${headCols} shrink-0 ${compactVideo ? '-mt-1' : 'py-1 bg-slate-900 border-t border-black/50'}`}>
          <span aria-hidden="true" className={compactVideo ? undefined : 'bg-[#212126] border-r border-[#090909] -my-1'} />
          <div className="px-1">
            <TimelineScrollbar
              total={scrollEnd}
              start={zoom.windowStart}
              span={windowSeconds}
              mark={backTo}
              onScroll={(start) => {
                zoom.setFollow(false);
                zoom.scrollTo(start);
              }}
            />
          </div>
        </div>
      )}

      {played && <PlacesList anchor={placesOpen ? backBox.current : null} places={playedState.places} timeOf={timeOfPlace} wordsOf={wordsOf} onPick={goPlayed} onClose={() => setPlacesOpen(false)} />}

      {!(compactVideo && videoBridge) && pickedLineBar}

      {/* Split at pauses / Tighten silences: its settings, what they cut, Listen and Apply */}
      {tighten && (
        <div role="group" aria-label="Split at pauses" className="rounded-xl border border-slate-700 bg-slate-900/95 px-3.5 py-3 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <ScissorsLineDashed className="w-4 h-4 shrink-0 text-slate-300" />
            <span className="text-[13px] font-semibold text-slate-100 whitespace-nowrap">Split at pauses</span>
            <span className="text-[11.5px] text-slate-500">
              {tightenTargets.length === 1 ? `${tightenOnTrack ? 'clip' : 'line'} ${tightenTargets[0].label}` : `${tightenTargets.length} parts`} · red is cut · Enter applies, Esc cancels
            </span>
          </div>
          <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
            <div className="flex items-center gap-2 text-[12.5px] text-slate-300">
              <span className="w-[8.5rem] shrink-0 whitespace-nowrap">The silence</span>
              <div className="flex flex-wrap gap-1.5">
                {(['keep', 'remove'] as const).map((silence) => (
                  <button
                    key={silence}
                    type="button"
                    onClick={() => silenceTighten(silence)}
                    aria-pressed={tighten.settings.silence === silence}
                    className={panelChip(tighten.settings.silence === silence)}
                    title={silence === 'keep' ? 'Cut in the middle of each pause; every piece stays where it was (D)' : 'Take the silence out of each pause, down to the shortest pause kept (Q)'}
                  >
                    {silence === 'keep' ? 'Keep it, split only' : 'Remove'}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2 text-[12.5px] text-slate-300">
              <span className="w-[8.5rem] shrink-0 whitespace-nowrap">Close up</span>
              <div className="flex flex-wrap gap-1.5">
                {(['off', 'picked', 'all'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => closeUpTighten(mode)}
                    disabled={(mode === 'picked' && tighten.picked.length === 0) || (mode === 'all' && tightenOnTrack)}
                    aria-pressed={tighten.closeUp === mode}
                    className={panelChip(tighten.closeUp === mode)}
                    title={
                      mode === 'off'
                        ? 'Nothing moves: every piece stays where it was'
                        : mode === 'picked'
                          ? tighten.picked.length === 0
                            ? 'Pick the lines to join first (Shift-click), then press Q'
                            : 'The picked parts play back to back; the first part after them keeps its place, so the next scene stays in sync'
                          : 'Every part plays back to back from the first: for audio with no picture, as later lines drift from the video'
                    }
                  >
                    {mode === 'off' ? 'Off' : mode === 'picked' ? (tightenOnTrack ? 'Picked clips only' : 'Picked lines only') : 'All lines'}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2 text-[12.5px] text-slate-300">
              <span className="w-[8.5rem] shrink-0 whitespace-nowrap">Silence below</span>
              <button
                type="button"
                onClick={() => setTighten({ ...tighten, settings: { ...tighten.settings, levelDb: 'auto' } })}
                className={panelChip(tighten.settings.levelDb === 'auto')}
                title="A little above each line's own room tone"
              >
                Auto
              </button>
              <input
                type="range"
                min={-70}
                max={-30}
                step={1}
                value={tighten.settings.levelDb === 'auto' ? tighten.manualDb : tighten.settings.levelDb}
                onChange={(e) => setTighten({ ...tighten, settings: { ...tighten.settings, levelDb: Number(e.target.value) } })}
                className="flex-1 min-w-0 accent-indigo-400 cursor-default"
              />
              <span className="w-12 shrink-0 text-right tabular-nums whitespace-nowrap text-indigo-300">
                {tighten.settings.levelDb === 'auto' ? 'Auto' : `${tighten.settings.levelDb} dB`}
              </span>
            </label>
            <label className="flex items-center gap-2 text-[12.5px] text-slate-300">
              <span className="w-[8.5rem] shrink-0 whitespace-nowrap" title={tighten.settings.silence === 'keep' ? 'A pause longer than this is split in its middle' : 'What is left of each pause, and between closed-up parts'}>
                {tighten.settings.silence === 'keep' ? 'Split pauses over' : 'Shortest pause kept'}
              </span>
              <input
                type="range"
                min={0.04}
                max={tightenOnTrack ? 3 : 0.6}
                step={0.01}
                value={tighten.settings.minPause}
                onChange={(e) => setTighten({ ...tighten, settings: { ...tighten.settings, minPause: Number(e.target.value) } })}
                className="flex-1 min-w-0 accent-indigo-400 cursor-default"
              />
              <span className="w-12 shrink-0 text-right tabular-nums whitespace-nowrap text-indigo-300">{Math.round(tighten.settings.minPause * 1000)} ms</span>
            </label>
            <label className={`flex items-center gap-2 text-[12.5px] text-slate-300 ${tighten.settings.silence === 'keep' ? 'opacity-40' : ''}`}>
              <span className="w-[8.5rem] shrink-0 whitespace-nowrap">Margin around words</span>
              <input
                type="range"
                min={0.01}
                max={0.2}
                step={0.01}
                value={tighten.settings.margin}
                disabled={tighten.settings.silence === 'keep'}
                onChange={(e) => setTighten({ ...tighten, settings: { ...tighten.settings, margin: Number(e.target.value) } })}
                className="flex-1 min-w-0 accent-indigo-400 cursor-default"
              />
              <span className="w-12 shrink-0 text-right tabular-nums whitespace-nowrap text-indigo-300">{Math.round(tighten.settings.margin * 1000)} ms</span>
            </label>
          </div>
          {!tightenOnTrack && <label className="flex items-center gap-2 text-[12px] leading-snug text-slate-400 cursor-default w-fit">
            <input
              type="checkbox"
              checked={tighten.checkWords}
              onChange={(e) => {
                setTighten({ ...tighten, checkWords: e.target.checked });
                if (e.target.checked) askWords(tightenTargets);
              }}
              className="shrink-0 accent-indigo-500"
            />
            Check words first: forced alignment, one request per line, so nothing said is cut
          </label>}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12.5px] text-slate-300">
            <span className="w-[8.5rem] shrink-0 whitespace-nowrap" title="Pauses the plain reading misses: on room tone, with a breath in them, or after a comma or a danda">
              More pauses
            </span>
            <div className="flex flex-wrap gap-1.5">
              {(['off', 'normal', 'strong'] as const).map((more) => (
                <button
                  key={more}
                  type="button"
                  onClick={() => setMorePauses({ more })}
                  aria-pressed={(tighten.settings.more ?? 'off') === more}
                  className={panelChip((tighten.settings.more ?? 'off') === more)}
                  title={
                    more === 'off'
                      ? 'Silence read as before: below the line’s room tone, never above -45 dB'
                      : more === 'normal'
                        ? 'Also pauses on room tone up to -30 dB, a pause that a little hiss would break, and gaps after a comma or a danda (with Check words first)'
                        : 'As Normal, and softer pauses too: closer to the speech level. Listen before you apply'
                  }
                >
                  {more === 'off' ? 'Off' : more === 'normal' ? 'Normal' : 'Strong'}
                </button>
              ))}
            </div>
            <label className={`flex items-center gap-1.5 whitespace-nowrap cursor-default ${tighten.settings.more && tighten.settings.more !== 'off' ? '' : 'opacity-40'}`}>
              <input
                type="checkbox"
                checked={tighten.settings.breaths !== false}
                disabled={!tighten.settings.more || tighten.settings.more === 'off'}
                onChange={(e) => setMorePauses({ breaths: e.target.checked })}
                className="shrink-0 accent-indigo-500"
              />
              A breath is silence
            </label>
            {tighten.settings.more && tighten.settings.more !== 'off' && (
              <span className="flex items-center gap-1.5 text-[11.5px] text-slate-500 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-[3px] bg-violet-500/60" aria-hidden="true" /> found by More pauses
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span aria-live="polite" className="text-[12.5px] text-slate-200">
              {!tightenPreview
                ? 'Loading the lines…'
                : tightenPreview.waiting > 0
                  ? `Checking the words of ${tightenPreview.waiting} line${tightenPreview.waiting === 1 ? '' : 's'}…`
                  : tightenPreview.cuts === 0 && tightenPreview.moved === 0
                    ? 'Nothing to cut or close up at these settings.'
                    : tightenSummary(tightenPreview)}
              {tightenAll && tightenPreview && tightenPreview.moved > 0 && (
                <span className="text-amber-300"> · later lines drift from the video</span>
              )}
              {tightenPreview && tightenPreview.failed > 0 && (
                <span className="text-amber-300"> · {tightenPreview.failed} line{tightenPreview.failed === 1 ? '' : 's'} left as they are: their words couldn't be checked</span>
              )}
            </span>
            <span className="flex-1" />
            <button type="button" onClick={listenTighten} disabled={!tightenPreview || (tightenPreview.cuts === 0 && tightenPreview.moved === 0)} className="h-8 px-3 shrink-0 whitespace-nowrap rounded-lg border border-slate-700 text-[12.5px] text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-default flex items-center gap-1.5">
              <Play className="w-3.5 h-3.5" /> Listen
            </button>
            <button type="button" onClick={applyTighten} disabled={!tightenPreview || tightenPreview.waiting > 0} className="h-8 px-3 shrink-0 whitespace-nowrap rounded-lg bg-indigo-500 hover:bg-indigo-400 text-[12.5px] font-medium text-white disabled:opacity-40 cursor-default flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5" /> Apply
            </button>
            <button type="button" onClick={closeTighten} className="h-8 px-3 shrink-0 whitespace-nowrap rounded-lg border border-slate-700 text-[12.5px] text-slate-300 hover:bg-slate-800 cursor-default">
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Hints and notices under the lanes; the actions on the picked line sit in the tools row above */}
      {rangeTool && <p role="status" className="text-[12px] text-indigo-200">
        {aligningRange ? 'Matching the selected audio to its words…' : rangeWords ? `Selected: “${rangeWords.text}” · word boundaries matched. Choose a direction and Retake below.` : 'Drag inside one dub waveform to select words. For keyboard selection, open Takes, click a word, then Shift-click another.'}
      </p>}
      {/* Video edit: the hint floats over the foot of the lanes and takes no room, so the timeline is only as tall as its tracks */}
      {/* Edit timing (Mock B, 2026-12-19): the hint sits in the status bar's empty middle, left of Saved, as DaVinci's status line, and takes no row of its own */}
      <div className={compactVideo ? 'relative h-0 -mt-2 z-40 pointer-events-none' : 'relative h-0 z-40 pointer-events-none'}>
        {/* Short hints only, at a fixed height, so the row never wraps and the timeline stays put; the whole guide is under Shortcuts (?) */}
        <span className={compactVideo ? 'absolute right-3 bottom-7 max-w-[70%] flex items-center justify-end [&>span]:rounded-md [&>span]:bg-slate-950/90 [&>span]:px-2' : `absolute right-24 bottom-[3px] h-[18px] max-w-[55%] flex items-center justify-end`}>
          {!compactVideo && (toldSave === 'error' || (status.notice && !toast)) ? null /* the bar's middle says that */ : toast ? (
            <span aria-live="polite" className="truncate min-w-0 text-[12px] text-amber-300">{toast}</span>
          ) : (
            (() => {
              const hint: Hint | null = overCut
                ? { text: 'Drag to move the cut', keys: [['Click', 'cut here'], ['B', 'blade off']] }
                : blade
                ? { text: compactVideo ? 'Click to cut where the line is' : 'Click a line to cut it', keys: [...(compactVideo ? [['Shift', 'every track'], ['Alt', 'no snap']] as [string, string][] : []), ['B', 'blade off']] }
                : hover && farView.far && !hoverOnFile && group.length <= 1
                  ? { text: 'Click to pick the line', keys: [['Ctrl + scroll', 'zoom in to move or trim it']] }
                : hover && !compactVideo
                  ? ZONE_HINT[hover.zone]
                  : group.length > 1
                    ? { text: `${group.length} lines picked: drag one to move them all` }
                    : pick
                      ? { text: 'Drag it down onto a gap in the dub', keys: [['Esc', 'let go']] }
                      : null;
              return (
                hint && (
                  <span className="truncate min-w-0 text-[12px] leading-6 text-slate-400">
                    {hint.text}
                    {hint.keys?.map(([key, what]) => (
                      <span key={key}>
                        <span className="mx-2.5 text-slate-600">·</span>
                        <kbd className="mr-1 font-[inherit] font-medium text-slate-200">{key}</kbd>
                        {what}
                      </span>
                    ))}
                  </span>
                )
              );
            })()
          )}
        </span>
      </div>

      {audio && (
        <input
          ref={fileInput}
          type="file"
          accept={AUDIO_ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.currentTarget.files ?? [])];
            e.currentTarget.value = '';
            const { track, at, index } = fileTarget.current;
            if (files.length > 0) void addAudio(files, at, track, index);
          }}
        />
      )}

      {/* A track's menu, or Add on the dub's lanes */}
      {fitted && createPortal(
        <MusicFitWindow
          key={songFitting}
          name={fitted.file.name}
          buffer={fitted.buffer}
          range={{ from: fitted.first.from, to: fitted.file.duration }}
          rate={fitted.first.rate || 1}
          lengths={fitted.lengths}
          onUse={useFit}
          onClose={() => setSongFitting(null)}
        />,
        document.body
      )}
      {trackMenu &&
        createPortal(
          <div
            ref={trackMenuRef}
            data-track-menu
            role="menu"
            aria-label={trackMenu.track ? `${trackById.get(trackMenu.track)?.name ?? 'Track'}: track menu` : 'Tracks'}
            className="fixed z-[70] w-60 rounded-xl border border-slate-700 bg-slate-900 p-1 shadow-xl shadow-black/50"
            style={{ left: trackMenu.x, top: trackMenu.y }}
            onContextMenu={(e) => e.preventDefault()}
            onKeyDown={(e) => {
              e.stopPropagation();
              const items = [...(trackMenuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
              const at = items.indexOf(document.activeElement as HTMLElement);
              if (e.key.startsWith('Arrow')) {
                e.preventDefault();
                items[(at + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length]?.focus();
              } else if (e.key === 'Escape' || e.key === 'Tab') {
                e.preventDefault();
                closeTrackMenu();
              } else {
                const pressed = e.key === 'Delete' || e.key === 'Backspace' ? 'del' : e.key.toLowerCase();
                const entry = trackEntries.find((x) => x !== 'rule' && 'run' in x && x.shortcut?.toLowerCase() === pressed);
                if (entry && entry !== 'rule' && 'run' in entry) {
                  e.preventDefault();
                  closeTrackMenu();
                  entry.run();
                }
              }
            }}
          >
            <div className="px-2.5 pt-1 pb-1.5 text-[11px] text-slate-500 truncate">
              {trackMenu.at === undefined && pickedHeads.length > 1 && pickedHeads.includes(trackMenu.track ?? trackMenu.head ?? (trackMenu.source ? SOURCE_ROW_KEY : DUB_LOCK)) ? `${pickedHeads.length} tracks` : trackMenu.head ? laneLabel(trackMenu.head) : trackMenu.track ? (pickedHeads.length > 1 && pickedHeads.includes(trackMenu.track) ? `${pickedHeads.length} tracks` : trackById.get(trackMenu.track)?.name) : trackMenu.source ? 'Original' : trackMenu.at !== undefined ? `Here · ${formatTimecode(trackMenu.at)}` : 'Tracks'}
            </div>
            {trackEntries.map((entry, n) =>
              entry === 'rule' ? (
                <div key={`rule-${n}`} role="separator" className="my-1 mx-1.5 h-px bg-slate-800" />
              ) : 'colours' in entry ? (
                <div key="colours" role="group" aria-label="Track colour" className="h-8 px-2.5 flex items-center justify-between">
                  {entry.colours.map((c) => (
                    <button
                      key={c.name}
                      type="button"
                      role="menuitemradio"
                      aria-checked={c.on}
                      aria-label={c.name}
                      title={c.name}
                      onClick={() => {
                        closeTrackMenu();
                        c.pick();
                      }}
                      className={`w-4 h-4 rounded-[5px] grid place-items-center cursor-default ring-offset-2 ring-offset-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 ${c.on ? 'ring-2 ring-slate-100' : 'hover:ring-2 hover:ring-slate-500'} ${c.value ? '' : 'border border-slate-600'}`}
                      style={{ background: c.value ?? 'transparent' }}
                    >
                      {!c.value && <X className="w-2.5 h-2.5 text-slate-400" />}
                    </button>
                  ))}
                </div>
              ) : 'heights' in entry ? (
                <div key="heights" role="group" aria-label="Track height" className="h-8 px-2.5 flex items-center gap-2.5 text-[12.5px] text-slate-200">
                  <span className="text-slate-400"><ArrowUpDown className="w-3.5 h-3.5" /></span>
                  Height
                  <span className="ml-auto flex rounded-md border border-slate-700 overflow-hidden">
                    {entry.heights.map((h) => (
                      <button
                        key={h.name}
                        type="button"
                        role="menuitemradio"
                        aria-checked={h.on}
                        aria-label={h.name}
                        title={h.name}
                        onClick={() => {
                          closeTrackMenu();
                          h.pick();
                        }}
                        className={`w-7 h-[22px] text-[11px] font-semibold cursor-default focus:outline-none focus-visible:bg-slate-700 ${h.on ? 'bg-slate-700 text-slate-50' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'}`}
                      >
                        {h.short}
                      </button>
                    ))}
                  </span>
                </div>
              ) : (
                <button
                  key={entry.label}
                  type="button"
                  role="menuitem"
                  aria-disabled={entry.off || undefined}
                  onClick={() => {
                    if (entry.off) return;
                    closeTrackMenu();
                    entry.run();
                  }}
                  className={`w-full h-7 px-2.5 rounded-md flex items-center gap-2.5 text-left text-[12.5px] whitespace-nowrap hover:bg-slate-800 focus:bg-slate-800 focus:outline-none cursor-default ${entry.off ? 'opacity-40' : ''} ${entry.danger ? 'text-rose-300' : 'text-slate-200'}`}
                >
                  <span className={entry.danger ? 'text-rose-300' : 'text-slate-400'}>{entry.icon}</span>
                  {entry.label}
                  <KeyHint keys={entry.shortcut} className="ml-auto font-mono text-[10.5px] text-slate-500" />
                </button>
              )
            )}
          </div>,
          document.body
        )}

      {/* Tracks with clips on them go only after a yes */}
      <CenteredPanel open={deleting !== null} onClose={closeDeleting} label="Delete track" className="max-w-[23rem] p-5" layerClassName="z-[80]">
        {deleting && (
          <>
            <h2 className="text-[15px] font-semibold text-slate-50 break-words">Delete {deleting.name}?</h2>
            <p className="mt-2 text-[13px] leading-relaxed text-slate-300">
              {deleting.clips === 1 ? 'The clip' : `The ${deleting.clips.toLocaleString('en-US')} clips`} on {deleting.ids.length === 1 ? 'it' : 'them'} will go too. Undo brings everything back.
            </p>
            <div className="mt-5 flex justify-end gap-2 text-[13px] font-medium">
              <button type="button" onClick={closeDeleting} className="h-8 px-3.5 rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-default">
                Cancel
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => {
                  closeDeleting();
                  deleteTracks(deleting.ids);
                }}
                className="h-8 px-3.5 rounded-lg bg-rose-600 text-white hover:bg-rose-500 cursor-default"
              >
                Delete
              </button>
            </div>
          </>
        )}
      </CenteredPanel>

      {/* The line's right-click menu: the everyday actions as icons, then the rest by priority */}
      {menu &&
        current &&
        lineMenu &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={`${groupName(group.length > 1 ? group : [current])}`}
            className="line-menu fixed z-[70] w-72 rounded-xl border border-slate-700 bg-slate-900 p-1 shadow-xl shadow-black/50"
            style={{ left: menu.x, top: menu.y }}
            onContextMenu={(e) => e.preventDefault()}
            onKeyDown={(e) => {
              e.stopPropagation();
              // Arrows walk what is in sight: the side menu's entries once it is open.
              const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])].filter((el) => el.offsetParent !== null);
              const at = items.indexOf(document.activeElement as HTMLElement);
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
              } else if (e.key === 'ArrowRight' && (document.activeElement as HTMLElement | null)?.getAttribute('aria-haspopup')) {
                e.preventDefault();
                (document.activeElement?.parentElement?.querySelector<HTMLElement>('.line-menu-sub [role="menuitem"]'))?.focus();
              } else if (e.key === 'ArrowLeft' && (document.activeElement as HTMLElement | null)?.closest('.line-menu-sub')) {
                e.preventDefault();
                (document.activeElement?.closest('.line-menu-subwrap')?.querySelector<HTMLElement>(':scope > [role="menuitem"]'))?.focus();
              } else if (e.key === 'Escape' || e.key === 'Tab') {
                e.preventDefault();
                closeMenu();
              } else {
                // An entry's own shortcut runs it from the menu too.
                const pressed = e.key === 'Delete' || e.key === 'Backspace' ? 'del' : e.key.toLowerCase();
                const entry = menuItems.find((x) => x.shortcut?.toLowerCase() === pressed);
                if (entry) {
                  e.preventDefault();
                  runEntry(entry);
                }
              }
            }}
          >
            <div className="px-2.5 pt-1 pb-1.5 flex items-baseline gap-1.5 text-[11px] text-slate-500 min-w-0">
              <span className="shrink-0 font-semibold text-slate-200">
                {group.length > 1 ? `${group.length} lines picked` : `${current.original ? 'Clip' : 'Line'} ${current.label}`}
              </span>
              {group.length === 1 && current.unit?.text && <span className="truncate">{current.unit.text}</span>}
            </div>
            {lineMenu.quick.length > 0 && (
              <div className="flex gap-0.5 px-0.5 pb-1 mb-1 border-b border-slate-800">
                {lineMenu.quick.map((entry) => (
                  <button
                    key={entry.label}
                    type="button"
                    role="menuitem"
                    onClick={() => runEntry(entry)}
                    title={entry.shortcut ? `${entry.label} (${entry.shortcut})` : entry.label}
                    aria-label={entry.label}
                    aria-keyshortcuts={entry.shortcut}
                    className="flex-1 min-w-0 h-11 rounded-md flex flex-col items-center justify-center gap-1 text-[10.5px] text-slate-300 hover:bg-slate-800 hover:text-white focus:bg-slate-800 focus:outline-none cursor-default"
                  >
                    {entry.icon}
                    <span className="max-w-full truncate leading-none">{entry.short}</span>
                  </button>
                ))}
              </div>
            )}
            {lineMenu.list.map((entry, n) => {
              if (entry === 'rule') return <div key={`rule-${n}`} role="separator" className="my-1 mx-1.5 h-px bg-slate-800" />;
              const row = 'w-full h-7 px-2.5 rounded-md flex items-center gap-2.5 text-left text-[12.5px] whitespace-nowrap hover:bg-slate-800 focus:bg-slate-800 focus:outline-none cursor-default';
              if ('sub' in entry) {
                return (
                  <div key={entry.label} className="line-menu-subwrap relative">
                    <button type="button" role="menuitem" aria-haspopup="menu" className={`${row} text-slate-200`}>
                      <span className="text-slate-400">{entry.icon}</span>
                      {entry.label}
                      <ChevronRight className="ml-auto w-3.5 h-3.5 text-slate-500" />
                    </button>
                    <div className="line-menu-sub" role="menu" aria-label={entry.label}>
                      <div className="w-60 rounded-xl border border-slate-700 bg-slate-900 p-1 shadow-xl shadow-black/50">
                        {entry.sub.map((item, k) =>
                          item === 'rule' ? (
                            <div key={`rule-${k}`} role="separator" className="my-1 mx-1.5 h-px bg-slate-800" />
                          ) : (
                            <button key={item.label} type="button" role="menuitem" onClick={() => runEntry(item)} className={`${row} text-slate-200`}>
                              <span className="text-slate-400">{item.icon}</span>
                              {item.label}
                              <KeyHint keys={item.shortcut} className="ml-auto font-mono text-[10.5px] text-slate-500" />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                );
              }
              return (
                <button key={entry.label} type="button" role="menuitem" onClick={() => runEntry(entry)} className={`${row} ${entry.danger ? 'text-rose-300' : 'text-slate-200'}`}>
                  <span className={entry.danger ? 'text-rose-400' : 'text-slate-400'}>{entry.icon}</span>
                  {entry.label}
                  <KeyHint keys={entry.shortcut} className="ml-auto font-mono text-[10.5px] text-slate-500" />
                </button>
              );
            })}
          </div>,
          document.body
        )}

      {/* A line's start, speed, gain and fades, over the line */}
      {lineProps &&
        current &&
        current.part.id === lineProps.id &&
        createPortal(
          <div
            ref={propsRef}
            role="dialog"
            aria-label={`${current.original ? 'Clip' : 'Line'} ${current.label}: start, speed, gain and fades`}
            className="fixed z-[70] rounded-xl border border-indigo-500/60 bg-slate-900 px-3 py-2.5 shadow-xl shadow-black/50"
            style={{ left: (lineProps.left + lineProps.right) / 2, top: lineProps.top }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key !== 'Escape') return;
              setLineProps(null);
              rootRef.current?.focus({ preventScroll: true });
            }}
          >
            <div className="mb-2 flex items-center gap-2">
              <span className="text-[12.5px] font-semibold text-slate-100">{current.original ? `Clip ${current.label}` : `Line ${current.label}`}</span>
              <span className="text-[10.5px] text-slate-500">scroll or ↑ ↓ to change · double-click a name to reset · Esc closes</span>
              <button
                type="button"
                onClick={() => {
                  setLineProps(null);
                  rootRef.current?.focus({ preventScroll: true });
                }}
                aria-label="Close"
                className="ml-auto h-6 w-6 rounded-md flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 cursor-default"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex flex-wrap items-end gap-3">{lineFields(current, true)}</div>
          </div>,
          document.body
        )}

      {/* Shortcuts, and how editing works */}
      {showHelp && (
        <KeysWindow
          onClose={() => {
            setShowHelp(false);
            rootRef.current?.focus({ preventScroll: true });
          }}
        >
          <p className="mt-2 text-[12.5px] leading-relaxed text-slate-400">
            Click a line on the dub lane to pick it. Drag its middle to move it (past other lines, into any gap it fits), an edge to trim it (Alt: stretch), a top corner to fade it, its top edge up or down for gain; Alt + drag the
            middle copies it (the line stays where it is, the copy goes where you drop it); Alt + Shift + drag slips the audio inside. With several lines picked, dragging one moves, fades or sets the gain of them all. To use the original's own voice (a laugh, a breath), drag across the Original lane to pick a stretch and drag it down onto the dub: all of it goes in, and dragged straight down it lands at its own time in the original.
          </p>
          <div className="mt-4 grid gap-x-8 gap-y-4 sm:grid-cols-2">
            {(compactVideo ? [VIDEO_EDIT_PLAYING, VIDEO_EDIT_WHOLE, VIDEO_EDIT_MORE, VIDEO_EDIT_COLOR, ...SHORTCUTS] : SHORTCUTS).map((section) => (
              <section key={section.title}>
                <h5 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{section.title}</h5>
                <dl className="flex flex-col">
                  {section.keys.map(([keys, what]) => (
                    <div key={what} className="flex items-baseline justify-between gap-4 border-b border-edge/80 py-1">
                      <dt className="text-[12.5px] text-slate-300">{what}</dt>
                      <dd className="shrink-0 font-mono text-[11.5px] text-indigo-200">{keys}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </KeysWindow>
      )}
    </div>
  );
};

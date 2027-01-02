
import { ownSize, playFile } from '../services/playFile';
import { useWarmUp } from './useWarmUp';
import { Maximize2, Redo2, Scan, Settings2, Spline, Undo2, Workflow, Mic, Crosshair, LayoutGrid, List } from 'lucide-react';
import {Angles,CompoundTimeline} from './StudioTimeline'
import type { StudioMonitor } from './VideoStudio';
import './video-studio.css';
import { CLIP_FX, ClipFxPage, clipFxKinds, V1_FX, findClipFx, withClipFx, type ClipFxId } from './ClipFxPage';
import { autoBalance, matchFrames } from '../services/colourMatch';
import { lookPixel } from '../services/colourTools';
import { colourUnder, readFramePixels } from '../services/frameRead';
import { WindowOverlay } from './WindowOverlay';
import { RAMP_PRESETS } from '../server/lib/clipFx.js';
import { V1FxPanel, type V1Scope } from './V1FxPanel';
import { cleanV1Fx, maskStretch, setV1Fx, v1FxOn, v1OwnOn, v1SourceTime, type V1FxSettings } from '../services/v1Fx';
import type { CardFocus } from './ClipFxCards';
import { CompEditor, type Backdrop } from './CompEditor';
import {buildPreset} from '../services/comp/presets'
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTextPart } from '../services/textPartPick';
import { createPortal } from 'react-dom';
import { ArrowLeftRight, FileText, Repeat, Activity, Layers, ArrowDownToLine, ArrowRightToLine, Eye, EyeOff, Captions, CaptionsOff, AudioLines, Check, Ellipsis, ZoomIn, Merge, Trash2, Music, Columns2, Film, Tag, Loader2, Maximize, Minimize, Minus, Palette, SquareDashed, Plus, RotateCcw, Scissors, Shapes, SlidersHorizontal, Subtitles, TriangleAlert, Type, X, Crop, LayoutTemplate, PersonStanding, ChevronDown, Contrast, Camera, Blend, Move, Grid3x3, Copy, Link2, Unlink2, FileVideo, Orbit, Smartphone, MousePointer2, MapPin, Clock, WholeWord, Search, ArrowLeft, PanelLeft, PanelRight, SlidersVertical, SkipBack, SkipForward, Play, Pause, ArrowUp, ArrowDown, ClipboardPaste, CopyPlus, ListChecks, Pencil } from 'lucide-react';
import type { SrtOptions } from '../services/srtService';
import { ScrollText, SquareDashedMousePointer } from 'lucide-react';
import { CaptionPresetBar } from './CaptionPresetBar';
import { ScriptPanel } from './ScriptPanel';
import type { ScriptLine, ScriptVoice } from '../services/scriptCuts';
import { TextPanel } from './TextPanel';
import { TitlesPanel, TITLE_BEHIND, TITLE_MINE, findTitles, keptOfTitle, titleKindCounts, titleMaker, type MakeText, type TitleKind } from './TitlesPanel';
import { deleteMotion, loadMotions, useMotions } from '../services/motionStore';
import { heldTime } from '../services/comp/controls';
import { AiBar, useAiBarOn, useAiFollow, useAiLane } from './AiWorkParts';
import { SaveFault, SaveSlot, useToldSave, type SaveState } from './StableLabel';
import { AiToolsIcon, AudioIcon, BladeIcon, ChatIcon, CaptionsIcon, CaptionVoiceIcon, CaptionVoiceOffIcon, ColorIcon, EffectsIcon, MediaIcon, MotionIcon, TitlesIcon, TrimIcon } from './icons/railIcons';
import { EFFECTS_TREE_WIDTH, EffectsBar, EffectsTree, LibrarySubBar, LibrarySubList, SUB_LIST_WIDTH, type LibrarySub } from './LibrarySubList';
import { AddsTo, LibraryViewProvider, keepLibraryView, readLibraryView, type LibraryView } from './LibraryTile';
import { MotionInspector, MotionLibrary, MOTION_KINDS, findMotions, motionKindCounts, type MotionTarget } from './MotionPanel';
import { CaptionWordsCard } from './CaptionWordsCard';
import { captionTune, MotionTuneCards, withCaptionTune, type MotionTune } from './MotionTuneCards';
import { presetById } from '../services/motion/play';
import { FramePanel, FramedPicture } from './FramePanel';
import { MediaBin, mediaWords, readMedia } from './MediaBin';
import { kindOf, withMedia } from '../services/timelineMedia';
import { TimelineImportWindow } from './TimelineImportWindow';
import { TimelineName, type TimelineControls } from './TimelineName';
import { SoundEffectsPage } from './SoundEffectsPage';
import { VoiceOverBar } from './VoiceOverBar';
import { ClipPanel } from './ClipPanel';
import { MultiClipPanel } from './MultiClipPanel';
import { AttributeBar, ClipAttributeBar, ClipFilePanel, ClipLooksPanel, copyClipAttributes, type ClipAttributes } from './ClipExtras';
import { PersonCard } from './PictureTools';
import { ClipColour, ColourDeck, FiltersPage, LookInspector, LookLaneBody, findLooks } from './LookPanels';
import { TransitionsPage, V1CutFxList, findTransitions, transitionKinds } from './TransitionsPage';
import { draggingCard } from './LibraryMarks';
import { MainTransformPanel } from './MainTransformPanel';
import { EASES, KeyEaseMenu } from './KeyedRange';
import { ColourScopes } from './ColourScopes';
import { markerHue, markerName, newMarker, sortMarkers } from './TimelineMarkers';
import { lookAt, lookDef, lookMath, NEUTRAL_GRADE, newLook, noiseAt, normalizeGrade, windowAt, type LookGrade, type LookId, type VideoLook } from '../services/videoLooks';
import { CUT_FX, cutFxName, setCutFx, setCutJoin, type CutFx, type CutFxKind } from '../services/cutFx';
import { deleteEffect, loadEffects, transitionsNow, useTransitions } from '../services/effectStore';
import type { Join } from '../services/joins';
import { joinById } from './JoinTiles';
import { useSmoothCuts } from './SmoothCuts';
import { TextMotionCanvas } from './TextMotionCanvas';
import { snapshotName, snapshotPng } from '../services/videoSnapshot';
import { saveFileAs } from '../services/saveFile';
import { SeenFind } from './SeenFind';
import { FixPicturePanel, useFixing, type FixHost } from './FixPicture';
import { asV1Lies, onPicture } from '../services/followPlace';
import { V1_TRACK } from '../services/v1Clips';
import { SourceViewer, type PlaceMode, type SourceMarks } from './SourceViewer';
import { ViewerDrop } from './ViewerDrop';
import { RenderCard } from './RenderCard';
import { useRenderInPlace } from './useRenderInPlace';
import { asRendered, isHeavy, renderKey, renderState, v1Heavy, v1Ready, type ClipRender, type V1Parts, type V1Render } from '../services/rendered';
import { makeClipRender, makeV1Render } from '../services/renderMake';
import { cacheFiles, cacheJobs, clipCacheId } from '../services/renderCache';
import { useRenderCache } from './useRenderCache';
import { useExportView } from './ExportNav';
import { makeNest } from '../services/nestMake';
import { contentSpan, nestKey } from '../services/nested';
import { Layers2 } from 'lucide-react';
import { TakesCard } from './ClipTakes';
import { v1Gaps } from '../services/clipFill';
import { onV1, openGaps, ownStretches } from '../services/v1Clips';
import { centreAt, cropOrigin, cropSize, type VideoFrame } from '../services/videoFrame';
import { clearPreviewCache } from '../services/comp/item'
import { grownForGood } from '../services/comp/grow'
import { IconMark, IconsPage, useIcons } from './IconsPage';
import { TEXT_MINE, TextsPage, findTextCards, textCard, textKindCounts } from './TextsPage';
import { findIcons, libraryIcon } from '../services/iconLibrary';
import { pickTextPart } from '../services/textPartPick';
import { iconDeco, type TextIcon } from '../services/iconItem';
import { freeTextRow, motionIdsOf, newIconItem, newTextItem, setTextKey, stickText, TEXT_TITLES, textFrom, textPlacedAt, textPlaceFor, withMotion, type TextItem } from '../services/textOverlay';
import { FollowTrail, PickThing, useFollower, type PickedBox } from './FollowThing';
import type { SceneWay } from '../services/cameraTrack';
import { followCovers } from '../services/follow';
import { clipKeysOn, windowPointsOn } from '../services/followKeys';
import { maskJob, v1MaskJob, onClock, pictureSize, pictureUnder, sameView, type OnScreen } from '../services/followPicture';
import { useKeysFirst } from './firstKeys';
import { MaskOverlay } from './MaskOverlay';
import type { MaskDesk } from './MaskCard';
import { cleanMasks, stickMask, type PathMask } from '../services/clipMasks';
import { layClip, layV1 } from '../services/followPlace';
import { ReviewPicture, type ReviewClock, type ReviewVideo } from './ReviewVideoPanel';
import { useLiveFrame } from './useLiveTime';
import { PageScrollLock } from './usePageScrollLock';
import { TallIcon } from './InspectorCard';
import { useAppBarHeight, useStepHeaderSlot } from './stepHeaderSlot';
import { useDubDrag, type DubDragFeed } from './useDubDrag';
import type { SyncEdits } from '../services/syncEditModel';
import { clipColoursOf, mixHex } from './lineColors';
import { passageRuns } from '../services/farView';
import type { DubLineActions, ExtraLane, LaneClock, PickedDubLine, SightEntry, TrackView, VideoTimelineBridge } from './SyncEditTimeline';
import { formatTimecode, PLAYHEAD_RED, TimecodeField, useTimecodeFps } from './TimelineControls';
import { Select } from './Select';
import { CrashGuard } from './CrashGuard';
import { MainMeter } from './MainMeter';
import { SoundMixer, SoundPage, SoundPanel, stripsOf, withNewBus, type BusListen, type SoundChoice, type SoundProps } from './SoundPanel';
import { ShotStrip } from './ShotStrip';
import { NodeGraph } from './NodeGraph';
import { GalleryPage, StillWipe } from './Gallery';
import { dropStill, keepStill, nextName, readStills, stillLook, wearStill, type GradeStill } from '../services/gallery';
import { gradeGl } from '../services/gradeGl';
import { framePixels } from '../services/nearFrames';
import { noiseLevel, noiseSetFor } from '../services/noiseMeasure';
import { allPassesAt, stepsOfLook } from '../services/gradePreview';
import { runTable } from '../services/gradeBake';
import { compileGraph, graphOf, hasGraph, IN, inputsOf, lookOfNode, withGraph, withNodeLook } from '../services/colourGraph';
import { useKeptFlag } from './useKeptFlag';
import { shotAt, shotsOf } from '../services/shots';
import { loudnessLog, setMonitorClock, setMonitorSound } from '../services/soundMonitor';
import { fpsLabel } from '../services/timecode';
import { nextShuttleSpeed, stepFrames, timecodeFps } from '../services/timecode';
import { scrub as heardSeek, scrubSoundOn, setScrubSound } from '../services/scrubSound';
import { DubLineHeadActions, DubLineInspector } from './DubLineInspector';
import { easeAt, keyTimes, moveKeyTime, withEase, visibleInserts, clipTransform, DEFAULT_TRANSFORM, keyBase } from '../services/videoEdit';
import { joinV1, keptLength as keptSeconds, skipRemoved, splitV1, splitV1AtShots, toggleV1Piece, v1Pieces, compoundMembers, makeCompound, breakCompound, tidyCompounds, type VideoSpan } from '../services/videoEdit';
import { useDetachedPanel } from './EditTools'
import { useLightAuto, useLightClips, useLightCopy, useLightPlay, useLightPool, useLightSound } from './useLightCopy';
import { setLightAuto, setLightPlay } from '../services/lightCopiesApp';
import { ShotsCard, useReframer, useShotFinder, useTextTracker } from './AutoTools';
import { openHiddenVideo, seekVideo } from '../services/personCutout';
import { DEFAULT_VIDEO_MIX, insertFileTime, insertFrom, insertLength, shiftKeys, insertSpeed, mediaName, type TransitionKind, mediaKey, captionIndexAt, captionWordTimes, holdCaptionGaps, DEFAULT_BRIDGE_SECONDS, type CaptionHold, fitCaptionsToVoice, captionsOutsideTrim, clampTrim, isTrimmed, isMoved, hasKeys, transformAt, MIN_TRIM_SECONDS, thumbTimes, insertTrack, videoInsertEnd, type ClipTransform, type ClipKeys, type MediaItem, type VideoInsert, type VideoMix, type VideoTracks, type VideoTrim } from '../services/videoEdit';
import { PopupMenu, useVideoInsertLanes, VideoInsertPicture, type MenuItem } from './VideoInsertLane';
import { MOTION_LABEL, PLACEMENT_LABEL, TITLE_ANIM_LABEL } from '../services/visualDirector';
import type { ClipLook } from '../services/videoEdit';
import { cutsOf, editEdge, editSound, liftMap, meetSound, piecesOf, placesOf, MIN_RUN, resetSound, rippleMap, runAt, runGaps, runsEnd, runsOf, savedRuns, soundSpans, sourceAt as v1SourceAt, swapMap, timelineAt, type Drop, type EdgeEdit, type EdgeResult, type SoundEdit, type TimeMap, type V1Piece, type V1Runs } from '../services/v1Runs';
import type { ArrangeHow } from '../services/v1Arrange';
import { V1SoundEdges } from './V1SoundEdges';
import { afterTime, cutEverything, moveAfter } from '../services/wholeTimeline';
import { edgeLabel, trimViewStore, V1Edges, V1TrimView } from './V1Edges';
import { V1Fades } from './V1Fades';
import { cleanFades, fadesOf, placeFades, setFade, type PlacedFade, type V1Fade } from '../services/v1Fades';
import { Zap } from 'lucide-react';
import { videoTimelineEnd } from '../services/videoEdit';
import { TrimMode, trimLineStore, type TrimTarget } from './TrimMode';
import { ROLL_CURSOR, TRIM_END_CURSOR, TRIM_START_CURSOR } from './trimCursors';
import { EdgeLight, TrimReach, TrimTip, useEdgePick, type TrimTold } from './TrimMarks';
import { BIG_STEP, edgeKey, litSide, pickEdge } from '../services/edgePick';
import { clipCuts, clipFrames, nearestCut, trimClips, trimV1, v1Cuts, type TrimCut, type TrimSide } from '../services/trimMode';
import { V1Pieces } from './V1Pieces';
import { cuesFromSrtText, cuesFromWords, lookOfText, secondSubtitles, type PlainCue } from '../services/secondSubtitles';
import { loopRange, nearestMark, splitLook, splitText, textCuts, type SnapMark } from '../services/clipEdit';
import { PersonLaneBody, PersonLaneHead, joinSpans, useBehindSpans, usePersonPrepare } from './PersonLane';
import { personPasses } from '../services/personLook';
import type { PersonCut } from './CaptionLook';
import type { ChangeVideoInserts } from '../services/videoInsertAudio';
import { SubtitleEditor, loadMaxCps } from './SubtitleEditor';
import type { BatchJob, EditedSubtitle, TimelineNote } from '../types';
import { subtitleStats, type WordTime } from '../services/subtitleEdits';
import { joinTexts, MIN_TEXT, moveText, putTexts, rollTexts, secondRoom, textMeeting, trimText } from '../services/textEdit';
import { captionGripAt, captionsMeet, joinCaptions, moveCaptions, onItsWords, pickedAgain, rollCaptions, splitCaptionAt, trimCaption, type CaptionGrip } from '../services/captionEdit';
import { CaptionOverlay, SAFE_PLATFORMS, type SafePlatform, type WordTimingState } from './CaptionLook';
import { ScreenBoxes, ScreenTextInspector, ScreenTextPanel, useScreenText } from './ScreenTextPanel';
import { CopyAnimationCard, languageName } from './CopyAnimationCard';
import { USE_FORMAT_EVENT, formatPageAsked } from '../services/formatStore';
import { EndSlideCard, EndSlidePanel, type EndSlideDesk } from './EndSlidePanel';
import { FormatPanel } from './FormatPanel';
import { SayItPanel, useSayIt } from './SayItPanel';
import { ChatDraftInspector, comparable, EditChatPanel, NewChatButton, useEditChat } from './EditChatPanel';
import { ChatCompare, MarkPlace } from './EditChatViewer';
import { clipOf, clipsWithDrafts, type ChatDraft, type ChatLine } from '../services/editChat';
import { chatFor, type FrameShot } from '../services/editChatStore';
import { updateVideoInserts } from '../services/videoInsertAudio';
import { copiedNow, fromElsewhere, setCopied, textOfCaption, type CopiedPicture } from '../services/projectClipboard';
import { goingBackTo, keepView, viewToRestore } from '../services/openProjects';
import { quietly } from '../services/playedPlaces';
import type { CopyDesk } from './copyDesk';
import { StoryPanel, useStory, type StoryDesk } from './StoryPanel';
import { SuperTextCard } from './SuperTextCard';
import { ReferenceViewer } from './ReferenceViewer';
import { copyLaneOf, copyLanes } from '../services/motionCopy';
import { isTrackShown, renumberedView, type LaneKind } from '../services/trackView';
import { useFresh } from './useFresh';
import { CopyCompareViewer, CopyGraphicInspector, CopyGraphicPanel, CopyLayerBar, LayerEye, useCopyGraphic } from './CopyGraphic';
import { compSize, coveredBox, refitCopies, type Graphic } from '../services/graphicCopy';
import { CAPTIONS_UNDER, shownCaptions, type CaptionsUnder, type OverPicture } from '../services/captionUnder';
import type { ScreenTextState, ScriptPair } from '../services/screenText';
import { StylePanel, findCaptionLooks } from './StylePanel';
import { ChangedNote, InspectorCard, InspectorIdentity, InspectorRange, InspectorTabs, Segmented, useChangedCount } from './InspectorCard';
import { PhoneticTextarea } from './review/PhoneticTextarea';
import { CAPTION_PRESETS, captionPresets, lookOnCaptions, lookPatch, motionOnCaptions, motionOnEvery, OWN_MOTION, styleForCue, withCaptionMotion, type CaptionStyle } from '../services/captionStyle';
import type { SaidWord, TrackSound, VideoGenerations } from '../services/videoEdit';
import type { AudioTrack } from '../services/syncEditModel';
import type { SpeakerMonitor } from '../services/speakerLevels';
import type { RoomHeard } from '../services/roomListen';
import { KineticFromSpeech } from './KineticFromSpeech';
import type { ProjectSound } from '../services/comp/heard';
import { spacingRem, type AppSpacing } from '../services/appSpacing';
import { useAppSpacing } from './AppSize';
import { frameFromVideo } from './GenerateBoxes';

/** Where a right-click on the caption or text tracks was, and on what: a caption, a text, or a track (its name or an empty spot). */
type LaneMenuAt = { x: number; y: number; t: number; head?: boolean; /** On a track's name: seeing it alone or not at all. */ sight?: SightEntry[] } & (
  | { kind: 'caption'; index: number }
  | { kind: 'text'; id: string }
  | { kind: 'captions' }
  | { kind: 'v1'; piece?: VideoSpan; gap?: VideoSpan }
  | { kind: 'texts'; lane: 'front' | 'behind' | 'screen' | 'sub2'; copy?: string }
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
const CAPTION_LANE_HEIGHT = 54;
const TEXT_LANE_HEIGHT = 26;
/** The speeds [ and ] step through, as the speed list had them. */
const PLAY_RATES = [0.75, 1, 1.25, 1.5];
/** The still nearest a time of the video's file. */
const thumbNear = (thumbs: Thumb[], t: number) => {
  let best: Thumb | undefined;
  for (const th of thumbs) if (!best || Math.abs(th.t - t) < Math.abs(best.t - t)) best = th;
  return best?.src;
};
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
  /** What V1 plays, each stretch where it is (services/v1Runs.ts). */
  runs: V1Runs;
  aspect: number;
  name: string;
  view: LaneView;
}> = ({ clock, thumbs, duration, runs, aspect, name, view }) => {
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
  const tileHeight = Math.max(8, laneHeight - 19);
  const tileWidth = Math.max(16, tileHeight * (aspect || 16 / 9));
  const nearest = (t: number) => {
    let best = thumbs[0];
    for (const th of thumbs) if (Math.abs(th.t - t) < Math.abs(best.t - t)) best = th;
    return best;
  };
  /** The stills of one stretch: side by side from its start, each the one nearest the moment of the file it stands over. */
  const tilesOf = (run: V1Runs[number]) => {
    const tiles: { t: number; src: string }[] = [];
    if (view !== 'film' || thumbs.length === 0 || laneWidth <= 0) return tiles;
    const length = run.to - run.from;
    const tileSeconds = (tileWidth / laneWidth) * windowSeconds;
    // What a wheel scroll can move into is drawn too: `behind` and `ahead` of the window.
    const first = Math.max(0, Math.floor((windowStart - behind - run.at) / tileSeconds));
    const last = Math.ceil((windowStart + windowSeconds + ahead - run.at) / tileSeconds);
    for (let k = first; k <= last && k * tileSeconds < length; k++) tiles.push({ t: k * tileSeconds, src: nearest(Math.min(run.to - 0.1, run.from + k * tileSeconds + tileSeconds / 2)).src });
    return tiles;
  };
  return (
    <div ref={ref} className="absolute inset-0 pointer-events-none">
      {duration > 0 &&
        runs.map((run) => {
          const length = run.to - run.from;
          if (run.at + length < windowStart - behind || run.at > windowStart + windowSeconds + ahead) return null;
          return (
            <div
              key={run.at}
              className="absolute top-0.5 bottom-0.5 rounded-[1px] overflow-hidden border border-black/70 bg-[#2a3d52]"
              style={{ left: `${pct(run.at)}%`, width: `${pct(run.at + length) - pct(run.at)}%` }}
            >
              {tilesOf(run).map((tile) => (
                <span
                  key={tile.t}
                  className="absolute top-0 bottom-[15px] bg-cover bg-center border-r border-black/60"
                  style={{ left: `${((tile.t / length) * 100).toFixed(4)}%`, width: tileWidth, backgroundImage: `url(${tile.src})` }}
                />
              ))}
              {view === 'ends' && thumbs.length > 0 && (
                <>
                  <span className="absolute left-0 top-0 bottom-[15px] bg-cover bg-center border-r border-black/60" style={{ width: tileWidth, backgroundImage: `url(${nearest(run.from).src})` }} />
                  <span className="absolute right-0 top-0 bottom-[15px] bg-cover bg-center border-l border-black/60" style={{ width: tileWidth, backgroundImage: `url(${nearest(run.to).src})` }} />
                </>
              )}
              <span
                // The clip's name on a blue band under its pictures, as Resolve's Edit page shows it (Mock A, 2026-12-10).
                className={`absolute left-0 right-0 bottom-0 px-1.5 text-[11px] leading-[15px] truncate text-[#e3edff] bg-[#2f62b3] ${view === 'name' ? 'top-0 flex items-center' : 'h-[15px]'}`}
              >
                {name}
              </span>
            </div>
          );
        })}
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

/** A caption held on its lane. */
interface CaptionDrag {
  lane: HTMLElement;
  index: number;
  grip: CaptionGrip;
  /** From afar, a press that only picks. */
  still: boolean;
  copy: boolean;
  t0: number;
  x0: number;
  moved: boolean;
  marks: SnapMark[];
  /** What goes along when it is moved: every caption on the dub lines under it, and how far those lines can go. */
  which: number[];
  goes: ((by: number) => number) | null;
  /** How far it has gone, as last drawn, and the captions then. */
  by: number;
  next: EditedSubtitle[] | null;
}
/** What a caption's drag tells beside the pointer and draws on its lane: where the edge is, and how far it can go. */
interface CaptionTold {
  told: TrimTold;
  at: number | null;
  reach: { from: number; to: number } | null;
}
/** A text held on its lane. */
interface TextDrag {
  lane: HTMLElement;
  id: string;
  grip: CaptionGrip;
  t0: number;
  x0: number;
  y0: number;
  moved: boolean;
  marks: SnapMark[];
  /** The other text of the cut held, for its middle. */
  mate: string | null;
  /** The copy's id, with Alt. */
  copy: string | null;
  /** Whether it may go from T1 to T2 and back. */
  lifts: boolean;
  next: TextItem[] | null;
  covered: number;
  /** Which of `next` is picked when it is let go. */
  pick: string;
}
const CAPTION_CURSOR: Record<CaptionGrip, string> = { move: '', start: TRIM_START_CURSOR, end: TRIM_END_CURSOR, rollStart: ROLL_CURSOR, rollEnd: ROLL_CURSOR };

type PanelId = 'icons' | 'sfx' | 'media' | 'captions' | 'style' | 'text' | 'speech' | 'motion' | 'clipfx' | 'titles' | 'filters' | 'transitions' | 'mix' | 'audio' | 'generate';
/** Top to bottom on the timeline: captions, then texts, then the video tracks, as titles sit over pictures in Resolve. */
const KIND_RANK: Record<string, number> = { captions: 0, text: 1, video: 2 };
/** ST2 sits right under ST1, over the texts. */
const laneRank = (lane: { key: string; kind?: string }) => (lane.key === 'sub2' ? 0.5 : KIND_RANK[lane.kind ?? ''] ?? 3);
/** What the right-hand inspector shows: the thing picked last, or the project when nothing is. */
type Focus = 'clip' | 'text' | 'caption' | 'look' | 'main' | 'audio' | null;
/**
 * The rail down the left (Mock A, 2026-12-22, docs/video-edit-final-2-mocks.html): one button for each
 * kind of work, each with its pages. Left is what you add; the Inspector, right, is how the picked thing
 * looks. Script, Captions, Screen text and Suggestions are panels of their own (PanelsShown); the rest are pages.
 */
type SectionId = 'chat' | 'script' | 'media' | 'titles' | 'effects' | 'captions' | 'color' | 'audio' | 'ai';
type PageId = PanelId | 'chat' | 'script' | 'screen' | 'copy' | 'suggest' | 'say' | 'story' | 'format' | 'fix';
const SECTIONS: { id: SectionId; label: string; icon: React.ComponentType<{ className?: string }>; hint: string; pages: { id: PageId; label: string }[] }[] = [
  { id: 'chat', label: 'Chat', icon: ChatIcon, hint: 'Say what should be on the video: new pictures, a picture changed, words over a line, or one of your formats', pages: [{ id: 'chat', label: 'Chat' }] },
  { id: 'script', label: 'Script', icon: ScrollText, hint: 'What is said, as text: pick words and press Delete to cut the video there', pages: [{ id: 'script', label: 'Script' }] },
  { id: 'media', label: 'Media', icon: MediaIcon, hint: 'Videos and pictures brought in: drag one onto the timeline', pages: [{ id: 'media', label: 'Media' }] },
  {
    id: 'titles',
    label: 'Titles',
    icon: TitlesIcon,
    hint: 'Ready titles, names and lower thirds, texts of your own, icons, and words from the speech',
    pages: [
      { id: 'titles', label: 'Titles' },
      { id: 'text', label: 'Texts' },
      { id: 'icons', label: 'Icons' },
      { id: 'speech', label: 'From speech' },
    ],
  },
  {
    id: 'effects',
    label: 'Effects',
    icon: EffectsIcon,
    hint: 'Animations for texts and captions, effects for clips, and transitions',
    pages: [
      { id: 'motion', label: 'Text animations' },
      { id: 'clipfx', label: 'Clip effects' },
      { id: 'transitions', label: 'Transitions' },
    ],
  },
  {
    id: 'captions',
    label: 'Captions',
    icon: CaptionsIcon,
    hint: 'Every caption as a list, and ready looks for them (Shift + C)',
    pages: [
      { id: 'captions', label: 'List' },
      { id: 'style', label: 'Styles' },
    ],
  },
  { id: 'color', label: 'Color', icon: ColorIcon, hint: 'Looks and grades over the video; Wide opens the wheels, curves and scopes', pages: [{ id: 'filters', label: 'Looks' }] },
  {
    id: 'audio',
    label: 'Audio',
    icon: AudioIcon,
    hint: 'How the MP4 sounds, and music to add',
    pages: [
      { id: 'mix', label: 'Mix' },
      { id: 'audio', label: 'Music and sounds' },
      { id: 'sfx', label: 'Sound effects' },
    ],
  },
  {
    id: 'ai',
    label: 'AI tools',
    icon: AiToolsIcon,
    hint: 'A film made from raw footage, a saved format put on this video, an animation said in words, suggested visuals, a thing taken out of the picture, words on the picture, new pictures and videos, and a reference’s animation',
    pages: [
      { id: 'story', label: 'Story' },
      { id: 'suggest', label: 'Suggestions' },
      { id: 'screen', label: 'Screen text' },
      { id: 'generate', label: 'Generate' },
      { id: 'copy', label: 'Copy animation' },
      { id: 'say', label: 'Say it' },
      { id: 'format', label: 'Format' },
      { id: 'fix', label: 'Fix the picture' },
    ],
  },
];
const sectionOf = (page: PageId) => SECTIONS.find((s) => s.pages.some((p) => p.id === page)) ?? SECTIONS.find((s) => s.id === 'media')!;
/** Pages with the one search over them. */
const SEARCH_SECTIONS: SectionId[] = ['media', 'titles', 'effects', 'color'];
type MotionKind = (typeof MOTION_KINDS)[number];
const CLIP_FX_SUBS: LibrarySub[] = clipFxKinds().map((k) => ({ ...k, label: k.id }));
/** The kinds whose own kinds list beside the rail (Mock D). */
type TreeParent = 'titles' | 'text' | EffectsPageId;
/** The three under Effects, in one tree. */
type EffectsPageId = 'motion' | 'clipfx' | 'transitions';
const isEffectsPage = (page: string): page is EffectsPageId => page === 'motion' || page === 'clipfx' || page === 'transitions';
/** What the one search lists, top to bottom (Music & sound is in Media; the tree narrows to it). */
const SEARCH_ORDER: PanelId[] = ['media', 'captions', 'style', 'titles', 'text', 'icons', 'motion', 'clipfx', 'transitions', 'filters'];
const NO_SCRIPT: ScriptLine[] = [];
/** No script lines given (a project without a translation). */
const NO_PAIRS: ScriptPair[] = [];
const NO_TEXTS: TextItem[] = [];
const NO_SPANS: { start: number; end: number }[] = [];
/** The nested timeline being made, among the renders. */
const NESTING = 'nest:new';
/** The icon rail of kinds down the Library's left side; folded, the Library is only this. */
const TREE_WIDTH = 68;
/** The rail's width at the app's Spacing: it follows the gaps, but never below the room its longest name needs. */
const railWidthAt = (spacing: AppSpacing) => Math.max(60, Math.round((TREE_WIDTH * spacingRem(spacing)) / 0.25));
/** What the Inspector's tabs are for each kind of thing picked (and for the project, with nothing picked). */
type InspectorTab = { id: string; label: string; icon: React.ComponentType<{ className?: string }>; hint: string };
const INSPECTOR_TABS: Record<'clip' | 'text' | 'caption' | 'project' | 'main' | 'look', InspectorTab[]> = {
  main: [
    { id: 'video', label: 'Video', icon: Film, hint: 'V1, the video itself: its size, place, pieces, speed ramp and stabilise' },
    { id: 'effects', label: 'Effects', icon: EffectsIcon, hint: 'Green screen, glitch, motion blur and camera shake on the video itself' },
    { id: 'cuts', label: 'Cuts', icon: Blend, hint: 'The effects on V1’s own cuts, where two shots meet' },
  ],
  clip: [
    { id: 'video', label: 'Video', icon: Move, hint: 'Transform, crop, opacity, blend, mask, speed, stabilise, split screen' },
    { id: 'effects', label: 'Effects', icon: EffectsIcon, hint: 'Green screen, glitch, motion blur, camera shake, follow a thing, and the looks over it' },
    { id: 'color', label: 'Color', icon: ColorIcon, hint: 'A look on this clip alone, a film look, sharpen, and one colour changed' },
    { id: 'transition', label: 'Transition', icon: Blend, hint: 'Fades, and the transition from the clip before' },
    { id: 'file', label: 'File', icon: FileVideo, hint: 'The file this clip plays, and how much of it' },
  ],
  text: [
    { id: 'text', label: 'Text', icon: Type, hint: 'The words, their font and size' },
    { id: 'style', label: 'Style', icon: Palette, hint: 'Colour, stroke, shadow, glow, box and decoration' },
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
  look: [
    { id: 'look', label: 'Look', icon: Contrast, hint: 'Which look, how strong, its wheels, LUT, noise, and where it is' },
    { id: 'tools', label: 'Effects', icon: EffectsIcon, hint: 'Film look (halation, bloom, grain, vignette), sharpen, and one colour changed' },
    { id: 'curves', label: 'Curves', icon: Spline, hint: 'Master, red, green and blue curves' },
    { id: 'nodes', label: 'Nodes', icon: Workflow, hint: 'More corrections after the look, in series or parallel' },
    { id: 'window', label: 'Window', icon: Scan, hint: 'Only inside a rectangle, which can follow a thing' },
  ],
  project: [
    { id: 'mp4', label: 'Output', icon: Film, hint: 'What the MP4 will be, what goes in, markers' },
    { id: 'captions', label: 'All captions', icon: Subtitles, hint: 'Every caption: how they are cut, how they look and come in (the Captions panel lists them)' },
  ],
};

/** The Effects Library: one width for every kind (drag its edge), kept on this computer; the picture takes the rest. */
const PAGE_WIDTH = 336;
const PAGE_MIN = 264;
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
type PanelsShown = { library: boolean; chat: boolean; script: boolean; captions: boolean; screen: boolean; suggest: boolean; say: boolean; story: boolean; format: boolean; fix: boolean; inspector: boolean; mix: boolean };
const NO_DRAFTS: ChatDraft[] = [];
const PANELS_KEY = 'dhvani.videoEdit.panels';
const PANELS_START: PanelsShown = { library: true, chat: false, script: false, captions: false, screen: false, suggest: false, say: false, story: false, format: false, fix: false, inspector: true, mix: false };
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

/** No sound tracks: the same empty list every time, so nothing is told anew. */
const NO_TRACKS: AudioTrack[] = [];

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
  /** The project's words, music and voice, for titles made in Motion that follow them. */
  compSound?: ProjectSound | null;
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
  /** A new lead-in; with `trim`, V1's cut changed in the same drag and is saved in the same step. */
  onLeadInChange?: (seconds: number, trim?: VideoTrim | null) => void;
  /** Edit timing, built with `lanes` as its extra lanes. */
  /** The project's timelines (services/timelines.ts), and what the name over the picture can do with them. */
  timelines?: TimelineControls;
  /** Opens the Voice changer on a recording; `onDone` gets it in the other voice. */
  onChangeVoiceOf?: (file: File, onDone: (file: File) => void) => void;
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
  audioTracks?: AudioTrack[];
  /** The sound tracks changed in the mixer (level, bus, own sound, volume line); `mix` in the same step when it changed too. */
  onAudioTracksChange?: (tracks: AudioTrack[], mix?: VideoMix) => void;
  /** Each sound track's mute and solo, the timeline's own. */
  trackMonitor?: Record<string, SpeakerMonitor>;
  onTrackMonitor?: (id: string, patch: Partial<SpeakerMonitor>) => void;
  /** How the MP4 mixes its sound, set in the Mix tab. */
  mix: VideoMix;
  onMixChange: (mix: VideoMix) => void;
  /** Hears a track and says which clean-up suits it (Audio, Listen and set). */
  onListenTrack?: (track: SoundChoice) => Promise<Partial<TrackSound> | null>;
  /** Match the room: hears the original (round `near`, in its own seconds, or all of it) and this strip. */
  onHearRoom?: (track: SoundChoice, near: number | null) => Promise<RoomHeard | null>;
  /** Whether Edit timing has saved every edit into the dub. */
  saveState?: SaveState;
  /** Why it could not, the way to try again, and what the last sync had to drop. */
  saveMessage?: string;
  onRetrySave?: () => void;
  saveNotice?: string;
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
  /** Files put in the bin beside what it holds by then, also after this window closed. */
  onAddToMedia?: (added: MediaItem[]) => void;
  /** A word about what this window left undone as it closed. */
  onLeft?: (text: string) => void;
  /** The export buttons, given what an export needs from here. */
  renderExport?: (info: { v1Fades: PlacedFade[]; trim: VideoTrim | null; length: number; insertLimit: number; videoSize: { width: number; height: number } | null; captions: EditedSubtitle[] }) => React.ReactNode;
  /** The Screen page's saved state (words found in the video, what replaces each). */
  screenText?: unknown;
  onScreenTextChange?: (state: ScreenTextState | null) => void;
  /** Generate boxes and the takes of generated clips, kept with the project. */
  generations?: unknown;
  onGenerationsChange?: (generations: VideoGenerations | null) => void;
  /** The script, line by line (what was said and its translation): where the Screen page's replacements come from. */
  scriptPairs?: ScriptPair[];
  /** The Script panel's lines: the words of both voices where they are heard, the original's language, and whether there is a dub. */
  script?: { lines: ScriptLine[]; language: string; dubbed: boolean };
  /** The script's dub words of these cues, for the picked dub line's Inspector to edit. */
  lineTexts?: (cueIds: string[]) => { id: string; text: string }[];
  /** A cue's dub words typed in the Inspector, as Review saves them. */
  onLineTextChange?: (id: string, text: string) => void;
  /** V1's pieces where the user put them (services/v1Runs.ts); null while V1 is the whole video from 0. */
  runs?: V1Runs | null;
  /** V1's pieces moved, taken off or closed up, with what goes along (services/v1Arrange.ts). */
  onArrangeV1?: (map: TimeMap, how: ArrangeHow, label: string) => void;
  /** Edits of the whole timeline as one step (services/wholeTimeline.ts): the project now, and how to change it. `captions`: cut along with it. */
  whole?: {
    project: BatchJob;
    apply: (change: (job: BatchJob) => { updates: Partial<BatchJob>; render?: boolean }, label: string, captions?: EditedSubtitle[]) => void;
  };
  /** The project as it is now, for an AI app's work on it (also inside a nested timeline). */
  aiProject?: BatchJob;
  /** The project, for what is kept with it. */
  projectId?: string;
  /** What a copy keeps of this project, and how one from another project is pasted. */
  copyDesk?: CopyDesk;
  /** The project's video file itself (the review video or the upload), for Scene detect and what reads the picture. */
  videoFile?: () => Promise<Blob | null>;
  /** The project for Story (AI tools): its footage, and the timelines it makes. */
  storyDesk?: StoryDesk;
  monitor?: StudioMonitor;
  /** An AI app's Copy animation look (dhvani_app_copy_animation): find and watch the texts on this video or a reference from the Media bin. */
  aiCopyLook?: { requestId: string; ref: string; watch: boolean } | null;
  onAiCopyLookDone?: (requestId: string, outcome: { result?: unknown; error?: string }) => void;
}> = ({
  projectId,
  copyDesk,
  videoFile,storyDesk,runs = null,onArrangeV1,whole,monitor,aiCopyLook,onAiCopyLookDone,
  screenText,
  onScreenTextChange,
  generations,
  onGenerationsChange,
  scriptPairs = NO_PAIRS,
  script,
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
  compSound = null,
  wordTiming,
  onSeek,
  onTogglePlay,
  total,
  playbackRate = 1,
  onPlaybackRateChange,
  snap = true,
  leadIn = 0,
  onLeadInChange,
  aiProject,
  renderTimeline,
  onChangeVoiceOf,
  timelines,
  inserts,
  onInsertsChange: onInsertsChangeGiven,
  videoTracks = null,
  onVideoTracksChange,
  fullscreenBlocked = false,
  trim,
  onTrimChange,
  renderExport,
  audioTracks = NO_TRACKS,
  onAudioTracksChange,
  trackMonitor,
  onTrackMonitor,
  mix,
  onMixChange,
  onListenTrack,
  onHearRoom,
  saveState = 'saved',
  saveMessage,
  onRetrySave,
  saveNotice,
  texts,
  onTextsChange: sendTexts,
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
  onAddToMedia,
  onLeft,
}) => {
  /** Every change of the clips, with a compound left with one clip made single again (pack 8). */
  const onInsertsChange: ChangeVideoInserts = useCallback(
    (clips, limit, audio, change) => onInsertsChangeGiven(tidyCompounds(clips), limit, audio, change),
    [onInsertsChangeGiven]
  );
  /** The app's bar over it: how tall it is, and the place in it for this step's buttons. */
  const barSlot = useStepHeaderSlot();
  const barHeight = useAppBarHeight();
  /** The Frame dropdown under the shape chip on the picture. */
  const [frameOpen, setFrameOpen] = useState(false);
  /** The Media bin's file shown in the Source viewer, whether the viewer shows it, and each file's In and Out. */
  const [source, setSource] = useState<MediaItem | null>(null);
  const [viewer, setViewer] = useState<'program' | 'source'>('program');
  const [sourceMarks, setSourceMarks] = useState<Record<string, SourceMarks>>({});
  /** Keys go to the Source viewer: the one picked of the two, or the one on screen with a single viewer. */
  const [dual,setDual]=useState(()=>localStorage.getItem('dhvani.edit.dual')==='on')
  const [angles,setAngles]=useState(false)
  /** Who speaks when, for Multicam: the original's own times, which the picture shows. */
  const angleLines=useMemo(()=>(script?.lines??[]).filter(l=>l.who).map(l=>({who:l.who,start:l.original[0]?.start??l.start,end:l.original[l.original.length-1]?.end??l.end})),[script])
  useEffect(()=>()=>{clearPreviewCache()},[])
  const [motionId,setMotionId]=useState<string|null>(null)
  /** Opens a title made of layers in Motion (editInMotion): for the timeline's bars, drawn before it. */
  const openInMotion=useRef<(id:string)=>void>(()=>{})
  const sourceShown = !angles && viewer === 'source' && (dual || !!source)
  const useDual=(next:boolean)=>{
    setDual(next);setViewer('program')
    try{localStorage.setItem('dhvani.edit.dual',next?'on':'off')}catch{}
  }
  /** Match frame: the moment the Source viewer goes to, counted so the same one twice still goes there. */
  const [sourceAt, setSourceAt] = useState<{ t: number; n: number } | null>(null);
  /** The frame at the playhead in its own file, in the Source viewer: the picked clip's when it is there, else the top one's, else the video's. */
  const matchFrame = (clip?: VideoInsert | null) => {
    const t = clipKeys.current.at();
    const over = (c: VideoInsert) => !c.still && c.start <= t && t < videoInsertEnd(c, insertLimit);
    const lane = clipKeys.current.lane;
    const on = clip ?? (lane.picked && over(lane.picked) ? lane.picked : [...inserts].filter((c) => over(c) && !videoTracks?.hidden?.includes(insertTrack(c))).sort((a, b) => insertTrack(b) - insertTrack(a))[0]);
    setAngles(false);
    setFrameOpen(false);
    if (on) {
      const held = media.find((m) => !m.sub && mediaKey(m.file) === mediaKey(on.file));
      setSource(held ?? { id: `on:${mediaKey(on.file)}`, file: on.file, kind: 'video', duration: on.duration });
      setSourceAt((was) => ({ t: insertFileTime(on, t), n: (was?.n ?? 0) + 1 }));
    } else {
      setSource(null);
      useDual(true);
      setSourceAt((was) => ({ t: v1SourceAt(runs, v1SourceTime(v1.fx, t).t) ?? 0, n: (was?.n ?? 0) + 1 }));
    }
    focusSource();
  };
  /** V1 is HDR (PQ or HLG), as its first frame says. */
  const [hdrVideo, setHdrVideo] = useState(false);
  useEffect(() => {
    setHdrVideo(false);
    const v = document.createElement('video');
    v.muted = true;
    v.preload = 'auto';
    v.onloadeddata = () => {
      try {
        const frame = new VideoFrame(v);
        setHdrVideo(['pq', 'hlg', 'smpte2084', 'arib-std-b67'].includes(String(frame.colorSpace.transfer)));
        frame.close();
      } catch {
        // Not known here: the MP4 still reads the file itself.
      }
      v.removeAttribute('src');
      v.load();
    };
    v.src = video.url;
    return () => {
      v.onloadeddata = null;
      v.removeAttribute('src');
    };
  }, [video.url]);
  const mediaNow = useRef(media);
  mediaNow.current = media;
  const addToMedia = (added: MediaItem[]) => (onAddToMedia ? onAddToMedia(added) : onMediaChange?.(withMedia(mediaNow.current, added)));
  /** A file put in the bin, unless it is there. */
  const keepInBin = async (file: File, kind: 'video' | 'image' = 'video') => {
    if (!onMediaChange || mediaNow.current.some((m) => mediaKey(m.file) === mediaKey(file))) return;
    const read = await readMedia(file, kind).catch(() => null);
    if (read) addToMedia([{ id: crypto.randomUUID(), file, kind, ...read }]);
  };
  /** This window closed while files were on their way to the timeline: they wait in the bin instead. */
  const leftBehind = (files: File[]) => {
    const kept = files.filter((f) => ['video', 'image'].includes(kindOf(f) ?? ''));
    for (const file of kept) void keepInBin(file, kindOf(file) as 'video' | 'image');
    const names = (list: File[]) => (list.length === 1 ? list[0].name : `${list.length} files`);
    if (kept.length) onLeft?.(`${names(kept)} did not go on the timeline, as Video edit was closed first. Find ${kept.length === 1 ? 'it' : 'them'} in the Media bin.`);
    else if (files.length) onLeft?.(`${names(files)} did not come in, as Video edit was closed first. Bring ${files.length === 1 ? 'it' : 'them'} in again.`);
  };
  /** A clip's file in the Media bin, brought into view. */
  const findInMedia = (clip: VideoInsert) => {
    openPageRef.current('media');
    window.setTimeout(() => {
      const item = media.find((m) => mediaKey(m.file) === mediaKey(clip.file));
      const el = document.querySelector<HTMLElement>(`[data-media-id="${CSS.escape(item?.id ?? `on:${mediaKey(clip.file)}`)}"]`);
      el?.scrollIntoView({ block: 'nearest' });
      el?.animate([{ outline: '2px solid var(--color-indigo-400)' }, { outline: '2px solid transparent' }], { duration: 1600 });
    }, 150);
  };
  /** In–Out of the Source viewer kept in the bin under a name of its own; the whole file stays there too. */
  const makeSubclip = async (from: number, to: number) => {
    const made = source?.file ?? (await videoFile?.().catch(() => null));
    if (!made || !onMediaChange) return setEditNote('This file cannot be kept in the bin.');
    const file = made instanceof File ? made : new File([made], video.name, { type: made.type });
    const base = (source ? mediaName(source) : video.name).replace(/\.[^.]+$/, '');
    const count = media.filter((m) => m.sub && mediaKey(m.file) === mediaKey(file)).length + 1;
    const read = await readMedia(file, 'video').catch(() => null);
    const item: MediaItem = { id: crypto.randomUUID(), file, kind: 'video', duration: source?.duration || read?.duration || to, thumb: source?.thumb ?? read?.thumb ?? null, width: source?.width ?? read?.width, height: source?.height ?? read?.height, sub: { from, to }, name: `${base} · part ${count}` };
    addToMedia([item]);
    setEditNote(`${item.name} is in the bin.`);
  };
  const focusSource=()=>{if(clock.isPlaying)onTogglePlay();setViewer('source')}
  const showProgram=()=>setViewer('program')
  /** Every change to the texts goes through here: a copied animation made longer or shorter keeps its way out at its end. */
  const [openCopies, setOpenCopies] = useState<Record<string, boolean>>({});
  const graphicsNow = useRef<Graphic[]>([]);
  const sendTextsNow = useRef(sendTexts);
  sendTextsNow.current = sendTexts;
  const onTextsChange = useCallback((next: TextItem[]) => sendTextsNow.current(graphicsNow.current.length ? refitCopies(next, graphicsNow.current) : next), []);
  const sourceId=source?.id??'__original'
  const placeSource=async(mode:PlaceMode,from:number,to:number)=>{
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
    () => (groupShift && groupIds.texts.size > 0 ? textsBefore.map((t) => (groupIds.texts.has(t.id) ? { ...textFrom(t, t.start + groupShift), end: t.end + groupShift } : t)) : textsBefore),
    [textsBefore, groupShift, groupIds]
  );
  const textsRef = useRef(texts);
  textsRef.current = texts;
  const textDrag = useRef<TextDrag | null>(null);
  /** What a text's drag tells beside the pointer and on its lane, while it lasts. */
  const [textTold, setTextTold] = useState<(CaptionTold & { id: string }) | null>(null);
  /** The press before this one on a text, for a double-click: the lane holds the pointer, so the page sees none. */
  const textPress = useRef({ id: '', at: 0 });
  /** A text being dragged up or down between T1 and T2: how far, in px, and where it would land. */
  const [textLift, setTextLift] = useState<{ id: string; behind: boolean } | null>(null);
  const onTextDrag = (id: string, seenX: number, seenY: number, done: boolean) => {
    // A text with place keyframes: the drag sets its keyframes at the playhead, not its place for all time.
    const at = (t: TextItem) => Math.round(Math.min(t.end - t.start, Math.max(0, (clock.getLiveTime?.() ?? clock.currentTime) - t.start)) * 1000) / 1000;
    const at0 = clock.getLiveTime?.() ?? clock.currentTime;
    const next = textsRef.current.map((t) => {
      if (t.id !== id) return t;
      // Stuck to a thing: it stays stuck, at another place on it.
      const { x, y } = textPlaceFor(t, at0, seenX, seenY);
      return t.keys?.x || t.keys?.y ? { ...t, keys: setTextKey(setTextKey(t.keys, 'x', at(t), x, 'inOut'), 'y', at(t), y, 'inOut'), tracked: undefined } : { ...t, x, y };
    });
    if (done) {
      setTextDraft(null);
      onTextsChange(next);
    } else setTextDraft(next);
  };
  const onTextChange = (id: string, patch: Partial<TextItem>, done: boolean) => {
    const at0 = clock.getLiveTime?.() ?? clock.currentTime;
    const next = textsRef.current.map((t) => {
      if (t.id !== id) return t;
      // A handle says where it is seen: stuck to a thing, that is not where it was put.
      if (!t.follow || (patch.x === undefined && patch.y === undefined)) return { ...t, ...patch };
      const seen = textPlacedAt(t, at0);
      return { ...t, ...patch, ...textPlaceFor(t, at0, patch.x ?? seen.x, patch.y ?? seen.y) };
    });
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
  const anyBehind = textsNow.some((t) => t.behind && !t.screen && !t.sub2 && !t.copy);
  const anyScreen = textsNow.some((t) => t.screen);
  /** Captions over the preview (CC), and the safe area guides; the guides' choice is kept. */
  const [showCaptions, setShowCaptions] = useState(true);
  /** Pack 7: A|B (the look on the right half only) and the scopes, preview only. */
  const [compare, setCompare] = useState(false);
  const [scopesOpen, setScopesOpen] = useState(false);
  /** The Gallery: stills with their colours, kept on this computer, and the one shown beside the shot. */
  const [stills, setStills] = useState<GradeStill[]>([]);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [wipe, setWipe] = useState<string | null>(null);
  const [grabbing, setGrabbing] = useState(false);
  const [galleryNote, setGalleryNote] = useState<string | null>(null);
  useEffect(() => {
    if (galleryOpen) void readStills().then(setStills, () => setGalleryNote('The stills kept here could not be read.'));
  }, [galleryOpen]);
  /** What the scopes read: V1's video and the live time (stable, so they keep one timer). */
  const scopeVideo = useCallback(() => stageRef.current?.querySelector<HTMLVideoElement>('video:not([data-standby])') ?? null, []);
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
  /** The height the picture and the timeline share, for the timeline to fit its tracks in its part of it (services/trackFit.ts). */
  const [bodyTall, setBodyTall] = useState(0);
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const read = () => setBodyTall(body.clientHeight);
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(read);
    watch.observe(body);
    return () => watch.disconnect();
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
  /** An AI app at work on this project: its track under the dub, and the picture going where it works. */
  const aiFollow = useAiFollow(aiProject?.id, onSeek, clock.isPlaying);
  const aiLane = useAiLane(aiProject, aiFollow.hand, onSeek);
  const { thumbs, duration, size: seenSize } = useVideoThumbs(video.url);
  const detachedInspector=useDetachedPanel('Inspector')
  const detachedLibrary=useDetachedPanel('Library')
  /** The light copies the viewer plays in place of big videos (services/lightCopies.ts); exports read the originals. */
  const lightV1 = useLightCopy(video.file);
  /** V1's own size: what is shown of a file the page cannot show itself is its light copy, which is smaller. */
  const videoSize = useMemo(() => (seenSize && video.file ? ownSize(video.file, seenSize) : seenSize), [seenSize, video.file, lightV1]);
  const lightAuto = useLightAuto();
  const lightPlay = useLightPlay();
  const lightUrl = lightPlay ? lightV1.url : null;
  const sourceSound = useLightSound(source?.file ?? video.file);
  const lightSource = lightPlay ? sourceSound : null;
  const lightClips = useLightClips();
  const pool = useLightPool(video.file, media);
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
  /** V1 as it plays: its stretches of the file, and where the last one ends. */
  const v1Runs = useMemo(() => runsOf(runs, duration), [runs, duration]);
  const v1End = runs ? runsEnd(v1Runs) : duration;
  const length = Math.max(v1End, total);
  const insertLimit = length;
  const [appendQueue, setAppendQueue] = useState<MediaItem[]>([]);
  const appending = useRef(false);
  /*
   * Screen text looks in the video's own file, so it keeps the file's times:
   * with V1 in pieces, what it puts on the timeline goes where that moment
   * of the picture plays now.
   */
  const textsSeen = useRef(new WeakSet<TextItem>());
  for (const t of texts) textsSeen.current.add(t);
  const screenTextsChange = (next: TextItem[]) => {
    const here = new Set(texts.map((t) => t.id));
    onTextsChange(
      !runs
        ? next
        : next.flatMap((t) => {
            if (textsSeen.current.has(t) || here.has(t.id)) return [t];
            const start = timelineAt(runs, t.start);
            return start === null ? [] : [{ ...t, start, end: start + t.end - t.start }];
          })
    );
  };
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
    onTextsChange: screenTextsChange,
    onSeek: (t) => onSeek(timelineAt(runs, t) ?? t),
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
  const { url: refCopy } = useLightCopy(refFile);
  const refUrl = useMemo(() => (refFile ? URL.createObjectURL(playFile(refFile)) : ''), [refFile, refCopy]);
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
  /** Copy animation: the whole graphics of the reference (or this video), taken apart. */
  const [panels, setPanels] = useState<PanelsShown>(readPanels);
  const [copyPage, setCopyPage] = useState(false);
  const refTime = useRef(0);
  const allGraphics = useMemo(() => [...(screen.state.graphics ?? []), ...Object.values(screen.state.refs ?? {}).flatMap((r) => r.graphics ?? [])], [screen.state.graphics, screen.state.refs]);
  graphicsNow.current = allGraphics;
  const copyG = useCopyGraphic({
    screen: shownScreen,
    refName: refItem?.file.name ?? null,
    active: copyPage && panels.screen,
    dubLanguage: targetLanguage,
    texts,
    onTextsChange,
    playhead: clock.currentTime,
    length,
  });
  const copyLive = useRef(copyG);
  copyLive.current = copyG;
  /** Opens a graphic by its id, wherever it was taken from. */
  const showGraphic = (id: string) => {
    const from = Object.entries(screen.state.refs ?? {}).find(([, r]) => r.graphics?.some((g) => g.id === id))?.[0] ?? '';
    if (from !== refKey) setRefKey(from);
    if (copyG.graphic?.id !== id) copyG.open(id);
  };
  const showGraphicNow = useRef(showGraphic);
  showGraphicNow.current = showGraphic;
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
  /** The time the Blade's line is on (a frame, or what it snapped to): every track cuts there. */
  const bladeT = useRef<number | null>(null);
  /** What a cut, join or blade click could not do, said in the status bar for a moment. */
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
  /** Ctrl + A was the last thing done: with tracks out of sight it picks every line seen, not every line. */
  const askedAll = useRef(false);
  useEffect(() => {
    const other = () => { askedAll.current = false; };
    window.addEventListener('pointerdown', other, true);
    return () => window.removeEventListener('pointerdown', other, true);
  }, []);
  /** All of the dub is picked along with the clips, texts and captions, so those stay picked. */
  const keepsGroup = useRef(() => Boolean(dubActions.current?.allPicked() || (askedAll.current && dubActions.current?.seenPicked())));
  const onDubPicked = useCallback((line: PickedDubLine | null) => {
    const was = lastDubId.current;
    lastDubId.current = line?.id ?? null;
    setDubLine(line);
    // A new pick opens its Inspector; a change to the same line (gain, a move) leaves the Inspector as it is.
    if (line && line.id !== was) {
      setFocus('audio');
      // Some of the dub picked lets a group of clips, texts and captions go; all of it (Ctrl + A) keeps it.
      if (multiRef.current.length > 0 && !keepsGroup.current()) setMulti([]);
    }
  }, []);
  /** Cut on a clip's menu: it, or everything picked with it; filled in further down. */
  const cutClips = useRef<(id: string) => void>(() => {});
  const copyClips = useRef<(id: string) => void>(() => {});
  /** What a dragged clip lands on besides clips and the playhead: markers, V1's cuts, the dub, captions, texts. */
  const snapMarks = useRef((): SnapMark[] => []);
  const clipGroup = useMemo(
    () => ({
      ids: groupIds.clips,
      shift: groupShift,
      grab: (id: string, e: React.PointerEvent<HTMLElement>, lane: LaneClock) => groupApi.current.grab(`c:${id}`, e, lane),
      toggle: (id: string) => groupApi.current.toggle(`c:${id}`),
      cut: (id: string) => cutClips.current(id),
      copy: (id: string) => copyClips.current(id),
      marks: () => snapMarks.current(),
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
        fileTime: (t) => v1SourceAt(runs, t) ?? t,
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
  const captionsUnder: CaptionsUnder = videoTracks?.captionsUnder ?? 'up';
  const setCaptionsUnder = (under: CaptionsUnder) => {
    const { captionsUnder: _was, ...rest } = tracksNow.current.videoTracks ?? {};
    const next = under === 'up' ? rest : { ...rest, captionsUnder: under };
    onVideoTracksChange(Object.keys(next).length > 0 ? next : null);
  };
  const turnCaptions = (which: number[], off: boolean) => {
    const set = new Set(which);
    actions.current.saveCaptions(captionsRef.current.map((c, n) => {
      if (!set.has(n) || Boolean(c.off) === off) return c;
      const { off: _was, ...rest } = c;
      return off ? { ...rest, off: true } : rest;
    }));
  };
  /** The edits of every track, in a clip's own menu too: declared before the lanes, which draw that menu. */
  const wholeMenu = useRef((_t: number, _where: string): MenuItem[] => []);
  /** Render in place: the clips and stretches of V1 being made into files that play smoothly here. */
  const renders = useRenderInPlace((text) => setEditNote(text));
  /** The clips a nested timeline is being made of now: they wait for it, together. */
  const [nesting, setNesting] = useState<ReadonlySet<string>>(new Set());
  const renderShare = (id: string) => renders.now.find((r) => r.id === id || (r.id === NESTING && nesting.has(id)))?.share ?? null;
  const clipsNow = useRef({ inserts, limit: insertLimit });
  clipsNow.current = { inserts, limit: insertLimit };
  /** A clip as the preview plays it: from its own render, else from the one the cache made of it, else as it is. */
  const played = (clip: VideoInsert) => {
    if (!isHeavy(clip) || renderState(clip) === 'ready') return asRendered(clip);
    const kept = cacheOn ? (cacheFiles.get(clipCacheId(clip)) as ClipRender | undefined) : undefined;
    return asRendered(kept ? { ...clip, rendered: kept } : clip);
  };
  const renderClip = (clip: VideoInsert) =>
    renders.add(clip.id, async (making) => {
      const now = clipsNow.current.inserts.find((c) => c.id === clip.id);
      if (!now) return;
      const made = await makeClipRender(now, making);
      const { inserts: list, limit } = clipsNow.current;
      const still = list.find((c) => c.id === clip.id);
      if (!still) return;
      onInsertsChange(list.map((c) => (c.id === clip.id ? { ...c, rendered: made } : c)), limit, undefined, { linked: true });
      setEditNote(renderKey(still) === made.key ? `${still.file.name} plays from its render now. The MP4 is still made from the original.` : `${still.file.name} was changed while it was rendered: render it again.`);
    });
  /** Nested timelines, filled in once the picture's size is known. */
  const nestOps = useRef({ open: (_c: VideoInsert) => {}, apart: (_c: VideoInsert) => {}, make: (_c?: VideoInsert): boolean => false, picked: (_c?: VideoInsert): Set<string> => new Set() });
  const insertsAll = useRef(inserts);
  insertsAll.current = inserts;
  /** Trim mode: the cut it is on (V1 is track 1) and which side of it goes. */
  const [trimCut, setTrimCut] = useState<(TrimCut & { side: TrimSide }) | null>(null);
  /** Playing round that cut: from, to, and where the playhead was. */
  const [roundPlay, setRoundPlay] = useState<{ from: number; to: number } | null>(null);
  const trimLine = useRef(trimLineStore()).current;
  /** Opens it on a cut, or on the one nearest the playhead; false when there is none. */
  const openTrim = useRef((_at?: TrimCut): boolean => false);
  const closeTrim = () => {
    setRoundPlay(null);
    setTrimCut(null);
  };
  /** Chat: its drafts, laid over the project while its panel is open. The rest of it is set up below (useEditChat). */
  const chatStore = chatFor(projectId ?? projectName ?? 'project');
  const chatDrafts = useSyncExternalStore(chatStore.subscribe, () => chatStore.get().drafts);
  const chatPicked = useSyncExternalStore(chatStore.subscribe, () => chatStore.get().picked);
  const chatShown = panels.chat ? chatDrafts : NO_DRAFTS;
  const pickChatDraft = useRef((_id: string) => {});
  /** A piece or a clip on V1 in its neighbour's place; `pick`: the piece stays picked. */
  /** Whether a lane is in sight on the timeline (Tracks shown); filled in further down. */
  const laneSeen = useRef((_kind: LaneKind, _key: string): boolean => true);
  const swapOnV1 = useRef((_span: VideoSpan, _way: 1 | -1, _pick?: boolean): boolean => false);
  /** Other files for clips: the timeline plays them from now on. */
  const relinked = useRef<(pairs: { old: MediaItem; next: MediaItem }[]) => void>(() => undefined);
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);
  relinked.current = (pairs) => {
    const byKey = new Map(pairs.map((pair) => [mediaKey(pair.old.file), pair]));
    const byId = new Map(pairs.map(({ old, next }) => [old.id, next]));
    let count = 0;
    const updated = inserts.map((c) => {
      const pair = byKey.get(mediaKey(c.file));
      if (!pair) return c;
      if (videoTracks?.locked?.includes(insertTrack(c))) throw new Error('Unlock all tracks using this media first.');
      const { old, next } = pair;
      if (old.kind === 'video' && next.duration < old.duration - 0.01) throw new Error('Shorter replacement: ' + next.file.name);
      count++;
      return { ...c, file: next.file, duration: c.still ? c.duration : next.duration };
    });
    if (count) onInsertsChange(updated, insertLimit, undefined, { linked: true });
    onMediaChange?.(media.map((m) => byId.get(m.id) ?? m));
    if (source && byId.has(source.id)) setSource(byId.get(source.id)!);
    setEditNote('Relinked ' + count + ' picture clips. Existing audio stays in place.');
  };
  const insertLane = useVideoInsertLanes(inserts, onInsertsChange, insertLimit, clock, onSeek, videoTracks, onVideoTracksChange, laneView, () => setFocus('clip'), blade, snap, clipGroup, generation, {
    fileByKey: (key) => media.find((m) => mediaKey(m.file) === key)?.file,
    keepFile: (file) => void keepInBin(file),
    onLeft: leftBehind,
    onMatchFrame: (clip) => matchFrame(clip),
    onFindInMedia: (clip) => findInMedia(clip),
    onAdjust: (clip) => adjustment.current(clip.start, videoInsertEnd(clip, insertLimit)),
    whole: () => wholeMenu.current(clock.getLiveTime?.() ?? clock.currentTime, 'at the playhead'),
    gaps: () => v1Gaps(runs),
    seen: (track) => laneSeen.current('video', track === 1 ? 'video' : `video-track-${track}`),
    onRenumber: (to) => {
      setTrackView((view) => renumberedView(view, to));
      setSoundTracks((view) => renumberedView(view, to));
    },
    // On V1 itself: its own pieces, and what goes along when it opens or closes. Not inside a nested timeline, whose V1 is the one outside.
    v1: onArrangeV1 && { pieces: piecesOf(runsOf(runs, duration), null), how: { source: duration, length, link: captionsLinked }, swap: (span, way) => swapOnV1.current(span, way) },
    nest: timelines?.nests && {
      of: (file) => insertsAll.current.find((c) => c.nest && mediaKey(c.file) === mediaKey(file))?.nest,
      canOpen: (clip) => Boolean(clip.nest && timelines.nests!.has(clip)),
      open: (clip) => nestOps.current.open(clip),
      apart: (clip) => nestOps.current.apart(clip),
      make: (clip) => nestOps.current.make(clip),
      count: (clip) => nestOps.current.picked(clip).size,
    },
    render: { share: renderShare, start: renderClip, stop: (id) => renders.stop(nesting.has(id) ? NESTING : id) },
    onTrimCut: (clip) => openTrim.current({ track: insertTrack(clip), at: clip.start }),
    trim: { on: Boolean(trimCut), flip: () => (trimCut ? closeTrim() : openTrim.current()) },
    drafts: chatShown.flatMap((d) => {
      if (d.kind !== 'picture') return [];
      const clip = clipOf(d, insertLimit);
      return [{ id: d.id, track: insertTrack(clip), start: clip.start, end: videoInsertEnd(clip, insertLimit), label: d.versions[d.at].name || 'Picture', picked: d.id === chatPicked, onPick: () => pickChatDraft.current(d.id) }];
    }),
  }, bladeT);
  // Re-read the timeline end between appends, even for rapid clicks across audio and video.
  useEffect(() => {
    const item = appendQueue[0];
    if (!item || appending.current || insertLane.importing) return;
    appending.current = true;
    const pending = item.kind === 'audio'
      ? dubActions.current?.addAudio(item.file, length)
      : insertLane.importFiles([item.file], length, insertLane.dest ?? (onArrangeV1 ? 1 : undefined), [item.sub ?? null]);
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
  const editKeys = useRef({ swap: (_way: 1 | -1) => {}, blade: false, setBlade: (_on: boolean) => {}, split: (): boolean => false, join: (): boolean => false, mute: (): boolean => false, retake: (): boolean => false, remove: (_ripple: boolean): boolean => false, loop: () => {}, trimHere: (_edge: 'start' | 'end') => {}, switchPicked: (): boolean => false });
  /** Ctrl + A / C / V, , and . , Delete and Esc on what is picked: filled in further down. */
  const groupKeys = useRef({ selectAll: () => {}, copy: () => {}, cut: () => {}, paste: () => {}, canPaste: (): boolean => false, nudge: (_frames: number) => {}, remove: (_ripple?: boolean) => {}, removePicked: () => {}, onCaption: (): boolean => false, onText: (): boolean => false, duplicate: () => {}, clear: () => {}, count: (): number => 0 });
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
        quietly(() => keys().seek(pos));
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
      heardSeek(() => keys().seek(stepFrames(at, frames, timecodeFps())));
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
  /** Delete, Esc and the arrows while words are picked in the Script panel: asked before anything else. */
  const scriptKeys = useRef<((e: KeyboardEvent) => boolean) | null>(null);
  /** Trim mode's keys (J K L, U, comma, full stop, Space), while it is open. */
  const trimKeys = useRef<((e: KeyboardEvent) => boolean) | null>(null);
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
      // A caption or a text held by the mouse: no key changes the list under it. Esc puts it back.
      if ((drag.current || textDrag.current) && !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) {
        if (e.key === 'Escape') {
          captionDragRef.current.end(false);
          textDragRef.current.end(false);
        }
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      // A sound track picked by its name was picked last: Delete, F2 and Esc are the timeline's, not a clip's picked before it.
      if (dubActions.current?.headKey(e)) return;
      // The edge picked on the timeline was pressed last: , . and, for a cut, Delete are its.
      if (scriptKeys.current?.(e) || trimKeys.current?.(e) || (!clipKeys.current.sourceShown && edgeKey(e))) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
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
      // Ctrl + Shift + B: every track cut at the playhead; Y: everything after it held together; Ctrl + Shift + , and . : swapped with its neighbour.
      if (mod && e.shiftKey && !e.altKey && k === 'b' && !inSource) wholeOps.current.cutAll(at());
      else if (!mod && !e.shiftKey && !e.altKey && k === 'y' && !inSource) wholeOps.current.hold(at());
      else if (mod && e.shiftKey && !e.altKey && !inSource && (e.code === 'Comma' || e.code === 'Period')) editKeys.current.swap(e.code === 'Comma' ? -1 : 1);
      // Ctrl + A, as in Resolve: everything on the timeline, whatever was picked before.
      else if (mod && !e.shiftKey && !e.altKey && k === 'a') {
        // The dub's lines first: picking them puts the Inspector on Audio, which would let a group picked before it go.
        askedAll.current = true;
        dubActions.current?.selectAll();
        group.selectAll();
      }
      // A stretch picked on the Original is what was picked last: a press anywhere else on the timeline lets it go.
      else if (mod && !e.shiftKey && !e.altKey && k === 'c' && dubActions.current?.stretchPicked()) done = inTimeline ? false : dubActions.current.key(e);
      // Delete too: a clip or text picked before the stretch is not what the user sees picked.
      else if (!mod && !e.altKey && (e.key === 'Delete' || e.key === 'Backspace') && dubActions.current?.stretchPicked()) done = inTimeline ? false : dubActions.current.key(e);
      else if ((onVideoThings || picking === 'caption') && mod && !e.shiftKey && !e.altKey && k === 'c') group.copy();
      else if (onGroup && mod && !e.shiftKey && !e.altKey && k === 'x') group.cut();
      else if (group.canPaste() && mod && !e.shiftKey && !e.altKey && k === 'v') group.paste();
      else if (onGroup && !mod && !e.altKey && (e.key === ',' || e.key === '.' || e.key === '<' || e.key === '>')) group.nudge((e.key === ',' || e.key === '<' ? -1 : 1) * (e.shiftKey ? 10 : 1));
      // One caption: a frame, or five, and its dub with it while Link is on.
      else if (picking === 'caption' && !mod && !e.altKey && (e.key === ',' || e.key === '.' || e.key === '<' || e.key === '>')) nudgeCaption.current((e.key === ',' || e.key === '<' ? -1 : 1) * (e.shiftKey ? BIG_STEP : 1));
      else if (group.count() > 1 && !mod && !e.altKey && (e.key === 'Delete' || e.key === 'Backspace')) group.remove(e.shiftKey);
      // Ctrl + D: a copy right after what is picked; Ctrl + /: play In to Out over and over, as Resolve's.
      else if (mod && !e.shiftKey && !e.altKey && k === 'd' && onVideoThings) group.duplicate();
      else if (mod && !e.shiftKey && !e.altKey && e.code === 'Slash') editKeys.current.loop();
      // Shift + [ and ]: what is picked (else the top clip under the playhead, else V1) starts or ends at the playhead.
      else if (!mod && !e.altKey && e.shiftKey && !inSource && picking !== 'audio' && (e.code === 'BracketLeft' || e.code === 'BracketRight')) editKeys.current.trimHere(e.code === 'BracketLeft' ? 'start' : 'end');
      // D: clips and captions off, or on again. A dub line keeps its own D (Split at pauses).
      else if (!mod && !e.altKey && !e.shiftKey && !inSource && k === 'd' && (picking === 'clip' || picking === 'caption')) done = editKeys.current.switchPicked();
      else if (group.count() > 1 && e.key === 'Escape') group.clear();
      else if (!mod && e.altKey && !e.shiftKey && k === 'x' && !inSource) rangeKeys.current.clear();
      // A caption or a text picked: that one, as Resolve cuts what is picked.
      else if (mod && !e.shiftKey && !e.altKey && k === 'b' && ((picking === 'text' && group.onText()) || (picking === 'caption' && group.onCaption()))) done = editKeys.current.split();
      else if (mod && !e.shiftKey && !e.altKey && k === 'b') {
        // Every track at the playhead, as Resolve's Ctrl + B: the clips over V1, and V1 itself.
        const clipsCut = lane.cutAtPlayhead({ quiet: true });
        if (!v1Ops.current.split(at()) && !clipsCut) lane.cutAtPlayhead();
      }
      // Lines and clips of the sound: Ctrl + C, X and V reach the timeline with the focus anywhere in the window.
      else if (mod && !e.shiftKey && !e.altKey && !inTimeline && dubActions.current && ((picking === 'audio' && (k === 'c' || k === 'x' || k === 'd')) || (k === 'v' && dubActions.current.hasCopied()))) done = dubActions.current.key(e);
      // Ctrl + T: a dissolve on the video clips; with a sound clip picked, Edit timing's crossfade (pack 6) has it.
      else if (mod && !e.shiftKey && !e.altKey && k === 't' && picking !== 'audio') lane.dissolveAtPlayhead();
      else if (mod && !e.shiftKey && !e.altKey && k === 'r') {
        if (lane.picked && !lane.picked.freeze) lane.setSpeed(lane.picked.id, 1);
      } else if (!mod && !e.altKey && e.shiftKey && k === 'r') lane.freezeAtPlayhead();
      else if (!mod && !e.altKey && e.shiftKey && k === 'g') lane.generateAtPlayhead();
      // Shift + C: the Captions panel, open or closed (it takes the Library's place).
      else if (!mod && !e.altKey && e.shiftKey && k === 'c') showPanel('captions', 'flip');
      // Shift + S: the sound heard, or not, while the playhead is dragged.
      else if (!mod && !e.altKey && e.shiftKey && k === 's') setScrubSound(!scrubSoundOn());
      // Ctrl + Shift + L: Link, as Resolve's linked selection: the dub and its captions move together, or each on its own.
      // Ctrl + Shift + G: what is picked on a timeline of its own.
      else if (mod && e.shiftKey && !e.altKey && k === 'g') done = nestOps.current.make();
      else if (mod && e.shiftKey && !e.altKey && k === 'l' && linkKeys.current.change) linkKeys.current.change(!linkKeys.current.linked);
      // Alt + T: the takes of the picked clip, open or closed; Esc closes them first.
      else if (!mod && e.altKey && !e.shiftKey && e.code === 'KeyT' && picking === 'clip') done = lane.openTakes();
      else if (e.key === 'Escape' && lane.closeTakes()) done = true;
      else if (mod || e.altKey) done = false;
      // ← → step a frame on the program (Shift: a second), as Resolve's; with a dub line picked they still go from line to line.
      else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !inSource && picking !== 'audio' && !(e.target as Element | null)?.closest?.('[data-own-arrows]')) {
        const back = e.key === 'ArrowLeft';
        if (e.shiftKey) {
          const now = at();
          shuttleApi.current.stop();
          seek(Math.max(0, now + (back ? -1 : 1)));
        } else shuttleApi.current.step(back ? -1 : 1);
      }
      // Its clip just gone, a second Delete is for nothing: a dub line picked before the clip is not what the user sees picked.
      else if ((e.key === 'Delete' || e.key === 'Backspace') && picking === 'clip') done = lane.picked ? lane.deletePicked(e.shiftKey) : true;
      else if ((e.key === 'Delete' || e.key === 'Backspace') && picking === 'look') done = dropLook();
      else if ((e.key === 'Delete' || e.key === 'Backspace') && picking === 'caption') group.removePicked();
      // V1, as Resolve's: Delete leaves the gap, Shift + Delete closes it, Delete on a gap closes that. A piece left out of the MP4 comes back.
      else if ((e.key === 'Delete' || e.key === 'Backspace') && picking === 'main' && (v1Ops.current.picked || v1Ops.current.gap)) done = v1Ops.current.remove(e.shiftKey) || v1Ops.current.toggle();
      else if ((e.key === 'Delete' || e.key === 'Backspace') && picking === 'audio') done = editKeys.current.remove(e.shiftKey);
      else if (e.shiftKey) done = false;
      else if (k === 'b') editKeys.current.setBlade(!editKeys.current.blade);
      else if (k === 'a') editKeys.current.setBlade(false);
      else if (e.key === 'Escape' && editKeys.current.blade) editKeys.current.setBlade(false);
      // Esc on the Color or the Sound page: back to the edit.
      else if (e.key === 'Escape' && !pickingNow.current && leaveWhole.current()) done = true;
      else if (k === 's') done = editKeys.current.split();
      else if (k === 'g') done = editKeys.current.join();
      else if (k === 'm') done = editKeys.current.mute();
      else if (k === 't') done = editKeys.current.retake() || (!inSource && openTrim.current());
      else if (k === 'q' && !inTimeline) flipViewer();
      else if (k === 'f' && !inSource) matchFrameRef.current();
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
  /** Where the copied animations lie on the picture, and when. */
  const over = useMemo<OverPicture[]>(() => {
    const size = frame.ratio !== 'source' && videoSize ? cropSize(videoSize, frame.ratio) : videoSize;
    const wide = size ? size.width / size.height : 16 / 9;
    return textsNow.flatMap((t) => {
      const g = t.copy?.graphic ? allGraphics.find((x) => x.id === t.copy!.graphic) : undefined;
      const box = g ? coveredBox(g, t.copy!.lane) : null;
      if (!g || !box) return [];
      const own = compSize(g.aspect);
      // The copy is fitted inside the picture, whatever its shape.
      const fx = wide > own.w / own.h ? own.w / own.h / wide : 1;
      const fy = wide > own.w / own.h ? 1 : wide / (own.w / own.h);
      return [{ start: t.start, end: t.end, box: { x: t.x + (box.x - 0.5) * fx, y: t.y + (box.y - 0.5) * fy, w: box.w * fx, h: box.h * fy } }];
    });
  }, [textsNow, allGraphics, videoSize, frame]);
  /** The subtitles as the picture and the MP4 show them: without the lines turned off, and clear of a copied animation. */
  const cuesOnPicture = useMemo(() => shownCaptions(heldCues, over, captionsUnder, captionStyle), [heldCues, over, captionsUnder, captionStyle]);
  const active = useCaptionAt(heldCues, clock);
  const [picked, setPicked] = useState(-1);
  const [maxCps] = useState(loadMaxCps);
  const editorListRef = useRef<HTMLDivElement | null>(null);
  /** The Effects Library kind open, and whether the Library is open (a click on the lit kind folds it to its list). */
  const [panel, setPanel] = useState<PanelId>('media');
  /** A Library page shows; the rail stays when it does not. */
  const pageOpen = panels.library;
  /** Leaves the Color or the Sound page; false when neither is open. */
  const leaveWhole = useRef<() => boolean>(() => false);
  /** A colour is being picked off the picture: Esc ends that first. */
  const pickingNow = useRef(false);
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
  const matchFrameRef = useRef(() => {});
  matchFrameRef.current = () => matchFrame();
  const showPanel = (name: keyof PanelsShown, want: boolean | 'flip') =>
    setPanels((was) => {
      const on = want === 'flip' ? !was[name] : want;
      if (was[name] === on) return was;
      const next = { ...was, [name]: on };
      // The Library, the Chat, the Script, the Captions panel, Screen text, Suggestions, Say it, Story and Format share the left: one at a time.
      if (on && (name === 'library' || name === 'chat' || name === 'script' || name === 'captions' || name === 'screen' || name === 'suggest' || name === 'say' || name === 'story' || name === 'format' || name === 'fix')) {
        next.library = name === 'library';
        next.chat = name === 'chat';
        next.script = name === 'script';
        next.captions = name === 'captions';
        next.screen = name === 'screen';
        next.suggest = name === 'suggest';
        next.say = name === 'say';
        next.story = name === 'story';
        next.format = name === 'format';
        next.fix = name === 'fix';
      }
      try {
        localStorage.setItem(PANELS_KEY, JSON.stringify(next));
      } catch {
        // Kept for this window only.
      }
      return next;
    });
  /** Whose words the Script panel cuts by: the dub's where there is one (the MP4 plays it), until the other is picked. */
  const [scriptPick, setScriptPick] = useState<ScriptVoice | null>(null);
  const scriptVoice: ScriptVoice = script?.dubbed ? (scriptPick ?? 'dub') : 'original';
  /** The kind picked under Titles and under Text effects in the tree (null: all of them), and which of the two are opened out. */
  const [librarySub, setLibrarySub] = useState<{ titles: TitleKind | null; text: string | null; motion: MotionKind | null; clipfx: string | null; transitions: string | null }>({ titles: null, text: null, motion: null, clipfx: null, transitions: null });
  /** Effects as thin rows, as DaVinci's, or as cards. */
  const [effectsView, setEffectsView] = useState<LibraryView>(readLibraryView);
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
  /** The user's own titles, kept in Motion or by an AI app: in the list as soon as there is one. */
  const keptMotions = useMotions();
  useEffect(() => {
    void loadMotions().catch(() => undefined);
    // The transitions AI apps made, for the Library's list.
    void loadEffects().catch(() => undefined);
  }, []);
  useWarmUp(texts, cutFx, inserts, clock.isPlaying);
  const titleSubs = useMemo<LibrarySub[]>(
    () => titleKindCounts(kindQuery).map(({ id, count }, n, all) => ({ id, label: id, count, gapBefore: id === TITLE_BEHIND || (n === 1 && all[0].id === TITLE_MINE) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kindQuery, keptMotions]
  );
  const motionSubs = useMemo<LibrarySub[]>(
    () => motionKindCounts(kindQuery).map(({ id, count }, i) => ({ id, label: id, count, gapBefore: i === 2 })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kindTick, kindQuery]
  );
  /** The Captions panel: only the too-fast ones, and its search (null: closed). */
  const [onlyFast, setOnlyFast] = useState(false);
  const [captionQuery, setCaptionQuery] = useState<string | null>(null);
  /** The Inspector's tab for each kind of thing picked, kept while the window is open. */
  const [inspectorTab, setInspectorTab] = useState<Partial<Record<keyof typeof INSPECTOR_TABS, string>>>({});
  /** Copy attributes in the Clip inspector: what Paste puts on another clip, while the window is open. */
  const [copiedAttributes, setCopiedAttributes] = useState<ClipAttributes | null>(null);
  /** A text's look and animation, and a caption's own look, copied to paste on another (Inspector, 2026-12-19). */
  const [copiedTextLook, setCopiedTextLook] = useState<Partial<TextItem> | null>(null);
  const [copiedCaptionLook, setCopiedCaptionLook] = useState<Pick<EditedSubtitle, 'look' | 'motion' | 'chunk'> | null>(null);
  // Every track until the timeline's dropdown says otherwise: opening a panel never changes the timeline (Mock A, 2026-12-22).
  const [trackView, setTrackView] = useState<TrackView>('all');
  /** Color as a page of its own (2026-12-30, docs/video-edit-studio-mock.html): the picture large, the wheels, curves and scopes under it, V1 as a strip of shots in the timeline's place. Off: the narrow panel only. */
  const [wideColor, setWideColor] = useKeptFlag('dhvani.videoEdit.colorPage', true);
  /** The timeline shown on the Color page too, in place of the strip. */
  const [colorTimeline, setColorTimeline] = useKeptFlag('dhvani.videoEdit.colorTimeline', false);
  /** Heavy stretches made ready by themselves (services/renderCache.ts). */
  const [cacheOn, setCacheOn] = useKeptFlag('dhvani.videoEdit.renderCache', true);
  const exportOpen = useExportView().kind !== null;
  /** Audio › Mix: the track whose sound is shown, its wide panel, and what is heard of it all. */
  const [soundTrack, setSoundTrack] = useState<SoundChoice>('dub');
  const [wideSound, setWideSound] = useKeptFlag('dhvani.videoEdit.soundPage', true);
  const [soundTracks, setSoundTracks] = useState<TrackView>('audio');
  const [soundInspector, setSoundInspector] = useState(false);
  const [withEffects, setWithEffects] = useState(true);
  const [busListen, setBusListen] = useState<BusListen>({});
  // A track or a bus that went: its strip's page gives way to the music's.
  const soundShown = stripsOf(mix, audioTracks).some((s) => s.id === soundTrack) ? soundTrack : 'music';
  const soundSpanEnd = trim?.end ?? total;
  const soundSpanStart = trim?.start ?? 0;
  const hearOriginalAlone = monitor?.solo === 'source';
  // Only what the mix is told of them: a track renamed or coloured is the same sound.
  const stripsKey = JSON.stringify(audioTracks.map(({ id, bus, sound }) => [id, bus, sound]));
  useEffect(() => {
    const beds = ['music', ...(mix.buses ?? []).map((b) => b.id)] as const;
    const soloed = beds.find((b) => busListen[b as 'music'] === 'solo');
    const listen = {
      dub: !soloed,
      original: !soloed,
      ...Object.fromEntries(beds.map((b) => [b, soloed ? b === soloed : busListen[b as 'music'] !== 'muted'])),
    };
    const span = { start: soundSpanStart, end: soundSpanEnd };
    // What plays is the MP4's own mix. The original soloed is heard even when it is not in the MP4; Without plays every track as it came.
    const played = !withEffects
      ? { ...DEFAULT_VIDEO_MIX, original: true, originalDb: 0, duck: false }
      : hearOriginalAlone && !mix.original
        ? { ...mix, original: true, originalDb: 0 }
        : mix;
    const strips = audioTracks.map(({ id, bus, sound }) => ({ id, ...(withEffects && { bus, sound }) }));
    setMonitorSound({ mix: played, span, listen, strips });
  }, [mix, withEffects, busListen, stripsKey, hearOriginalAlone, soundSpanStart, soundSpanEnd]);
  // Another setting is another sound: its loudness is measured from here.
  useEffect(() => loudnessLog.reset(), [mix, withEffects]);
  useEffect(() => () => {
    setMonitorSound(null);
    loudnessLog.reset();
  }, []);
  const liveClock = useRef(clock);
  liveClock.current = clock;
  useEffect(() => {
    const tell = () => {
      const c = liveClock.current;
      setMonitorClock({ t: c.getLiveTime?.() ?? c.currentTime, rate: c.isPlaying ? playbackRate : 0 });
    };
    tell();
    if (!clock.isPlaying) return;
    const timer = window.setInterval(tell, 200);
    return () => window.clearInterval(timer);
  }, [clock.isPlaying, clock.isPlaying ? 0 : clock.currentTime, playbackRate]);
  const soundProps: SoundProps = {
    mix,
    onChange: onMixChange,
    clock,
    tracks: audioTracks,
    onTracks: (tracks, next) => onAudioTracksChange?.(tracks, next),
    track: soundShown,
    onTrack: setSoundTrack,
    withEffects,
    onWithEffects: setWithEffects,
    onListen: async (track) => (onListenTrack ? onListenTrack(track) : null),
    onHearRoom: async (track, place) => {
      if (!onHearRoom) return null;
      const t = clock.getLiveTime?.() ?? clock.currentTime;
      return onHearRoom(track, place === 'here' ? (v1SourceAt(runs, t) ?? t) : null);
    },
  };
  /** An effect clicked in the Library opens its card in the Clip inspector. */
  const [clipFocus, setClipFocus] = useState<CardFocus>(null);
  const openPageRef = useRef<(page: PageId) => void>(() => {});
  /** Bring in XML or EDL is open. */
  const [bringIn, setBringIn] = useState(false);
  /** The voice-over bar under the picture. */
  const [voiceOver, setVoiceOver] = useState(false);
  /** A look's window being drawn on the picture; and what Auto balance or Match last said. */
  const [drawingWindow, setDrawingWindow] = useState(false);
  useKeysFirst();
  /** One colour's Pick: the next click on the picture gives the colour there. */
  const [picking, setPicking] = useState<((rgb: [number, number, number]) => void) | null>(null);
  pickingNow.current = picking !== null;
  useEffect(() => {
    if (!picking) return;
    const stop = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setPicking(null);
    };
    window.addEventListener('keydown', stop, true);
    return () => window.removeEventListener('keydown', stop, true);
  }, [picking]);
  const [colourNote, setColourNote] = useState<string | null>(null);
  /** V1's effects: on the piece picked, or on the whole video. */
  const [v1Scope, setV1Scope] = useState<V1Scope>('piece');
  /** The page each rail button opens on: its last one. */
  const [lastPage, setLastPage] = useState<Partial<Record<SectionId, PageId>>>({});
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
  /** Audio › Mix as a page of its own: the track's sound beside a small picture, and under them the sound's tracks with the mixer, as Resolve's Fairlight. */
  const soundPage = wideSound && pageOpen && panel === 'mix';
  const inspectorOpen = soundPage ? soundInspector : panels.inspector;
  const rightShown = inspectorOpen && !detachedInspector.detached ? inspectorShown : 0;
  const leftOpen = pageOpen || panels.chat || panels.script || panels.captions || panels.screen || panels.suggest || panels.say || panels.story || panels.format || panels.fix;
  /** The panel beside the rail; the Sound page has its own place, so only the rail stays. */
  const leftPanel = leftOpen && !soundPage;
  const libraryShown = Math.round(Math.min(leftPanel ? pageWidth : railWidth, Math.max(railWidth, room - rightShown)));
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
  // Edits of every track at once: the Blade's Shift + click and Ctrl + Shift + B cut, Y holds the rest of the timeline to move it.
  const onFrame = (t: number) => Math.round(t * timecodeFps()) / timecodeFps();
  const [holdAt, setHoldAt] = useState<number | null>(null);
  const held = useMemo(() => (holdAt !== null && whole ? afterTime(whole.project, holdAt, { source: duration }) : null), [holdAt, whole?.project, duration]);
  // Undone, or with nothing after it any more: let go.
  useEffect(() => {
    if (holdAt !== null && !held) setHoldAt(null);
  }, [holdAt, held]);
  // V1 cut by the Blade (pack 1, 2026-12-17): its pieces, the one picked, and what the keys do to them.
  // A piece cut out stays on the timeline (struck through); playback jumps over it and the exports leave it out.
  const [v1Pick, setV1Pick] = useState<VideoSpan | null>(null);
  const pieces = useMemo(() => piecesOf(v1Runs, trimNow), [v1Runs, JSON.stringify([trimNow.splits, trimNow.removed])]);
  const shots = useMemo(() => shotsOf(pieces, looks), [pieces, looks]);
  const gaps = useMemo(() => openGaps(runGaps(v1Runs), inserts), [v1Runs, inserts]);
  /** V1's clips of other files where they stand by themselves: a piece goes round them, and is swapped with them. */
  const ownOnV1 = useMemo(() => ownStretches(inserts, v1Runs.map((r) => ({ start: r.at, end: r.at + r.to - r.from }))), [v1Runs, inserts]);
  /** V1's fades, as they play on its pieces between In and Out. */
  const v1Placed = useMemo(() => placeFades(v1.fades, pieces, trimmed ? trimNow : {}), [JSON.stringify(v1.fades), pieces, trimmed, trimNow.start, trimNow.end]);
  /** Every cut on V1: the Blade's, and where pieces from different places in the video meet. */
  const v1CutTimes = useMemo(() => cutsOf(v1Runs, trimNow.splits), [v1Runs, JSON.stringify(trimNow.splits)]);
  /** V1 is in pieces that can be moved: cut by the Blade, or moved before. */
  const inPieces = Boolean(onArrangeV1) && (pieces.length > 1 || runGaps(v1Runs).length > 0);
  const v1PickNow = focus === 'main' && v1Pick && pieces.some((p) => Math.abs(p.start - v1Pick.start) < 1e-6 && Math.abs(p.end - v1Pick.end) < 1e-6) ? v1Pick : null;
  /** The cut pieces as a key, so the lanes draw again only when they change. */
  /** An empty stretch of V1 picked: Delete closes it. */
  const gapPickNow = focus === 'main' && v1Pick && !v1PickNow ? gaps.find((g) => Math.abs(g.start - v1Pick.start) < 1e-3 && Math.abs(g.end - v1Pick.end) < 1e-3) ?? null : null;
  const v1CutKey = JSON.stringify([trimNow.splits ?? [], trimNow.removed ?? []]);
  const saveTrim = (next: VideoTrim) => onTrimChange(isTrimmed(next, length) ? next : null);
  /** Pack 8: Scene detect cuts V1 at every shot change (read from the light copy when there is one). */
  const shotFinder = useShotFinder(
    async () => lightV1.copy ?? (await videoFile?.()) ?? null,
    (found) => {
      // Found in the video's own file: each where it plays on V1.
      const cuts = found.flatMap((t) => timelineAt(runs, t) ?? []);
      const { trim: next, added } = splitV1AtShots(trimNow, cuts, length);
      if (added > 0) saveTrim(next);
      return added;
    }
  );
  /** Track: a text follows the person in the picture. */
  const momentAt = (t: number) => v1SourceAt(runs, t);
  const textTracker = useTextTracker(momentAt);
  /** Stick to a thing: a box drawn on the Program, and the thing in it found in every frame. */
  const follower = useFollower();
  const [pickThing, setPickThing] = useState<{ id: string; done: (box: PickedBox) => void; hint?: string } | null>(null);
  /** The picked clip's mask being changed on the picture, and the pen. */
  const [maskAt, setMaskAt] = useState<{ clip: string; mask: string | null; pen: boolean } | null>(null);
  /** Pack 8: Auto reframe sets the Frame's keyframes so its window follows the speaker; V1's cuts are where it may jump. */
  const reframer = useReframer(
    () => {
      if (!videoSize || frame.ratio === 'source') return null;
      const win = cropSize(videoSize, frame.ratio);
      return {
        url: lightUrl ?? video.url,
        span: { start: trimNow.start, end: trimNow.end },
        removed: trimNow.removed ?? [],
        shots: v1CutTimes,
        at: momentAt,
        share: { across: win.width / videoSize.width, down: win.height / videoSize.height },
      };
    },
    (keys) => onFrameChange({ ...frame, keys })
  );
  /** Both for a right-click menu, at a time. */
  const wholeOps = useRef({ cutAll: (_t: number) => {}, hold: (_t: number) => {} });
  wholeOps.current = {
    cutAll: (asked) => {
      if (!whole) return;
      const t = onFrame(asked);
      const list = captionsRef.current;
      const n = captionsOff ? -1 : list.findIndex((c) => t > c.start + 0.1 && t < c.end - 0.1);
      const halves = n < 0 ? null : splitCaptionAt(list[n], t, captionLimitsNow, captionWords);
      const { cut } = cutEverything(whole.project, t, { source: duration, length }, insertLane.linked);
      if (cut === 0 && !halves) return setEditNote(`Nothing to cut at ${formatTimecode(t)}: it is on a cut already, or empty there.`);
      whole.apply((job) => ({ updates: cutEverything(job, t, { source: duration, length }, insertLane.linked).updates }), 'Cut every track', halves ? [...list.slice(0, n), ...halves, ...list.slice(n + 1)] : undefined);
      setEditNote(`Every track cut at ${formatTimecode(t)}: ${cut + (halves ? 1 : 0)} in all. Locked tracks stay whole. Y holds everything after the playhead, to move it.`);
    },
    hold: (asked) => {
      if (!whole) return;
      if (held) return setHoldAt(null);
      const t = onFrame(asked);
      const rest = afterTime(whole.project, t, { source: duration });
      if (!rest) return setEditNote(pieces.some((p) => p.start < t - 0.02 && p.end > t + 0.02) ? 'V1 runs on here with no cut after it. Ctrl + Shift + B cuts every track first; then Y holds the rest.' : 'There is nothing after this to hold.');
      setBlade(false);
      setHoldAt(rest.at);
      setEditNote(`Everything after ${formatTimecode(rest.from)} is held, on every track${rest.at > t + 0.03 ? " (V1's next cut)" : ''}: drag it, or , and . for a frame. A click or Esc lets go.`);
    },
  };
  const moveHeld = (d: number) => {
    if (!whole || !held) return;
    const by = Math.max(held.lo, d);
    if (Math.abs(by) < 1e-3) return setEditNote('There is no more room before it: something on a track ends there.');
    whole.apply((job) => {
      const rest = afterTime(job, held.at, { source: duration });
      const done = rest && moveAfter(job, rest, by, { source: duration, length });
      return { updates: done?.updates ?? {} };
    }, `Move everything after ${formatTimecode(held.from)}`);
    setHoldAt(Math.round((held.from + by) * 1000) / 1000);
    setEditNote(`Everything after ${formatTimecode(held.from)} is ${Math.abs(by).toFixed(2)} s ${by > 0 ? 'later' : 'earlier'}.`);
  };
  /** V1's sound alone (J and L cuts): its picture, the dub and the captions stay. */
  const saveSound = (next: V1Runs, label: string, more: Partial<BatchJob> = {}) => whole?.apply(() => ({ updates: { videoRuns: savedRuns(next, duration), ...more } }), label);
  /** Whether a piece's sound starts or ends apart from its picture, as it plays now. */
  const soundApart = (piece: V1Piece) => {
    const span = soundSpans(pieces)[pieces.indexOf(piece)];
    return Boolean(span) && (Math.abs(span.start - piece.start) > 1e-3 || Math.abs(span.end - piece.end) > 1e-3);
  };
  const v1Sound = useRef({ edit: (_runs: V1Runs, _by: number, _edit: SoundEdit) => {}, reset: (_piece: number) => {} });
  v1Sound.current = {
    edit: (next, by, asked) => {
      saveSound(next, asked.kind === 'roll' ? "Move the cut of V1's sound" : `Trim the ${asked.kind} of V1's sound`);
      const s = `${Math.abs(by).toFixed(2)} s`;
      setEditNote(`${asked.kind === 'roll' ? "The cut in V1's sound is" : `V1's sound ${asked.kind === 'start' ? 'starts' : 'ends'}`} ${s} ${by > 0 ? 'later' : 'earlier'}; the picture stayed. Double-click there puts it back with the picture.`);
    },
    reset: (n) => {
      if (!pieces[n] || !soundApart(pieces[n])) return;
      saveSound(resetSound(pieces, duration, n), "V1's sound back with its picture");
      setEditNote("V1's sound is back with its picture there.");
    },
  };
  /** Ctrl + Shift + , and . : the picked piece of V1 in its neighbour's place. */
  /** V1's lane with the clips of other files on it: drawn apart from the video, so a drag of one redraws only them. */
  const withV1Clips = (lane: ExtraLane): ExtraLane => {
    const over = lane.key === 'video' ? insertLane.onV1 : null;
    if (!over) return lane;
    const own = inserts.filter(onV1).map((c) => ({ start: c.start, end: videoInsertEnd(c, insertLimit), id: c.id }));
    return {
      ...lane,
      // A video dropped on V1 stands there.
      fileDrop: 'video',
      videoTrack: 1,
      pick: 'c',
      bars: [...(lane.bars ?? []), ...own],
      render: (at) => (
        <>
          {lane.render(at)}
          {over(at)}
        </>
      ),
    };
  };
  const swapV1 = (way: 1 | -1) => Boolean(v1PickNow) && swapOnV1.current(v1PickNow!, way, true);
  swapOnV1.current = (span, way, pick = false) => {
    const row = [...pieces, ...ownOnV1].sort((p, q) => p.start - q.start);
    const n = row.findIndex((p) => Math.abs(p.start - span.start) < 1e-3);
    const [a, b] = way === 1 ? [row[n], row[n + 1]] : [row[n - 1], row[n]];
    if (n < 0 || !onArrangeV1) return false;
    if (!a || !b) {
      setEditNote(`There is no piece of V1 ${way === 1 ? 'after' : 'before'} it.`);
      return true;
    }
    const len = row[n].end - row[n].start;
    const start = way === 1 ? b.end - len : a.start;
    const to = { start: Math.round(start * 1000) / 1000, end: Math.round((start + len) * 1000) / 1000 };
    if (pick) arrange(swapMap(a, b), 'Swap two pieces of V1', to);
    else onArrangeV1(swapMap(a, b), { source: duration, length, link: captionsLinked }, 'Swap two pieces of V1');
    setEditNote(`Swapped with the piece ${way === 1 ? 'after' : 'before'} it.${along}`);
    return true;
  };
  /** V1 rearranged: what goes along with Link on moves in the same step, and the piece stays picked where it went. */
  const arrange = (map: TimeMap, label: string, pick: VideoSpan | null) => {
    onArrangeV1?.(map, { source: duration, length, link: captionsLinked }, label);
    setV1Pick(pick);
    setFocus(pick ? 'main' : null);
  };
  const along = captionsLinked ? '' : ' Link is off: the dub, the captions and the clips stayed.';
  /** A piece dropped where it was dragged to. */
  const v1Move = useRef((_piece: VideoSpan, _drop: Drop) => {});
  v1Move.current = (piece, drop) => {
    if (!drop.map) return;
    const len = piece.end - piece.start;
    arrange(drop.map, 'Move a piece of V1', { start: drop.start, end: Math.round((drop.start + len) * 1000) / 1000 });
    setEditNote(`Piece moved to ${formatTimecode(drop.start)}${drop.cut === null ? '; where it was is empty' : ', between two others'}.${along}`);
  };
  /** What a dragged piece lands on besides the other pieces: the playhead, clips and markers. None with Snap off. */
  const v1Marks = useRef((): number[] | null => null);
  v1Marks.current = () => (snap ? [clock.getLiveTime?.() ?? clock.currentTime, ...inserts.flatMap((c) => [c.start, videoInsertEnd(c, insertLimit)]), ...(markers ?? []).map((m) => m.time)] : null);
  const trimView = useRef(trimViewStore()).current;
  const allCuts = () => [...(onArrangeV1 && !v1Off ? v1Cuts(pieces) : []), ...clipCuts(inserts, insertLimit, videoTracks)];
  openTrim.current = (at) => {
    const now = clock.getLiveTime?.() ?? clock.currentTime;
    const cut = at ?? nearestCut(allCuts(), now);
    if (!cut) {
      setEditNote('Trim mode needs a cut: two clips that touch, or V1 cut in two (Ctrl + B).');
      return true;
    }
    if (clock.isPlaying) onTogglePlay();
    setAngles(false);
    showProgram();
    setRoundPlay(null);
    setTrimCut((was) => ({ track: cut.track, at: cut.at, side: was?.side ?? 'both' }));
    onSeek(cut.at);
    return true;
  };
  /** The cut trim mode is on, found again after every change; its two frames, and what a trim of it does. */
  const trimTarget: TrimTarget | null = (() => {
    if (!trimCut) return null;
    const near = (c: TrimCut) => c.track === trimCut.track && Math.abs(c.at - trimCut.at) < 0.03;
    const frameTime = 1 / timecodeFps();
    const moved = (side: TrimSide, at: number) => {
      setTrimCut((c) => c && { ...c, side, at });
      onSeek(at);
    };
    if (trimCut.track === 1) {
      const cut = v1Cuts(pieces).find(near);
      if (!cut) return null;
      const url = lightUrl ?? video.url;
      return {
        id: `v1:${cut.at.toFixed(3)}:${trimCut.side}`,
        name: 'V1 cut',
        at: cut.at,
        left: { name: video.name, source: url, t: (side, by) => cut.left.from + cut.left.end - cut.left.start + (side === 'right' ? 0 : by) - frameTime },
        right: { name: video.name, source: url, t: (side, by) => cut.right.from + (side === 'left' ? 0 : by) },
        attempt: (side, d) => trimV1(pieces, duration, cut.left, cut.right, side, d),
        keep: (side, d) => {
          const { edit, result, at } = trimV1(pieces, duration, cut.left, cut.right, side, d);
          if (!result) return;
          v1Edge.current(edit, result);
          moved(side, at);
        },
      };
    }
    const cut = clipCuts(inserts, insertLimit, videoTracks).find(near);
    if (!cut) return null;
    return {
      id: `v${cut.track}:${cut.at.toFixed(3)}:${trimCut.side}`,
      name: `V${cut.track} cut`,
      at: cut.at,
      left: { name: cut.left.file.name, source: cut.left.file, still: Boolean(cut.left.still), t: (side, by) => clipFrames(cut.left, cut.right, side, by, insertLimit, frameTime).left },
      right: { name: cut.right.file.name, source: cut.right.file, still: Boolean(cut.right.still), t: (side, by) => clipFrames(cut.left, cut.right, side, by, insertLimit, frameTime).right },
      attempt: (side, d) => trimClips(inserts, cut.left, cut.right, side, d),
      keep: (side, d) => {
        const { clips, at, by } = trimClips(inserts, cut.left, cut.right, side, d);
        if (Math.abs(by) < 1e-3) return;
        onInsertsChange(clips, Math.max(insertLimit, videoTimelineEnd(clips, insertLimit)), undefined, { linked: insertLane.linked });
        moved(side, at);
      },
    };
  })();
  // Its cut is gone (undone, a clip deleted): trim mode closes.
  const trimLost = Boolean(trimCut) && !trimTarget;
  useEffect(() => {
    if (!trimLost) return;
    // A change can take a moment to come back: closed only if the cut is still not there.
    const timer = window.setTimeout(closeTrim, 400);
    return () => window.clearTimeout(timer);
  }, [trimLost]);
  /** Space in trim mode: a second and a half either side of the cut, over and over. */
  const playRound = () => {
    if (roundPlay) {
      setRoundPlay(null);
      if (clock.isPlaying) onTogglePlay();
      if (trimCut) quietly(() => onSeek(trimCut.at));
      return;
    }
    if (!trimCut) return;
    const span = { from: Math.max(0, trimCut.at - 1.5), to: trimCut.at + 1.5 };
    setRoundPlay(span);
    quietly(() => onSeek(span.from));
    if (!clock.isPlaying) onTogglePlay();
  };
  useEffect(() => {
    if (!roundPlay) return;
    const timer = window.setInterval(() => {
      const t = clipKeys.current.at();
      if (t >= roundPlay.to || t < roundPlay.from - 0.3) quietly(() => clipKeys.current.seek(roundPlay.from));
    }, 40);
    return () => window.clearInterval(timer);
  }, [roundPlay]);
  // Stopped some other way (the player's own button): the two frames are back.
  const roundPlayed = useRef(false);
  useEffect(() => {
    if (clock.isPlaying) roundPlayed.current = Boolean(roundPlay);
    else if (roundPlayed.current) {
      roundPlayed.current = false;
      setRoundPlay(null);
    }
  }, [clock.isPlaying, roundPlay]);
  /** An edge of V1 dragged, or set by a key or the Inspector: the piece stays picked. */
  const v1Edge = useRef((_edit: EdgeEdit, _result: EdgeResult) => {});
  /** Render in place for a piece of V1: filled in once its looks and cuts are known. */
  const v1RenderOps = useRef({ state: (_p: VideoSpan): 'none' | 'ready' | 'old' => 'none', share: (_p: VideoSpan): number | null => null, heavy: (_p: VideoSpan): boolean => false, start: (_p: VideoSpan) => {}, stop: (_p: VideoSpan) => {}, off: (_p: VideoSpan) => {} });
  v1Edge.current = (edit, result) => {
    const label = edgeLabel(edit);
    const lines = () => new Set((dubActions.current?.spans() ?? []).map((s) => s.start)).size;
    const had = lines();
    onArrangeV1?.(result.map, { source: duration, length, link: captionsLinked, edge: result, ripple: edit.ripple }, label);
    setV1Pick(result.piece);
    setFocus('main');
    const less = edit.kind === 'start' ? result.by > 0 : result.by < 0;
    const s = `${Math.abs(result.by).toFixed(2)} s`;
    setEditNote(
      edit.kind === 'roll'
        ? `V1's cut is ${s} ${result.by > 0 ? 'later' : 'earlier'}; the length is the same.${along}`
        : less
          ? `V1 piece ${s} shorter${edit.ripple ? ', and what came after it moved up' : ': black there in the MP4 where no clip is over it'}. Drag the edge back out to bring it back${captionsLinked && had > 0 ? ', with its dub and captions' : ''}.${along}`
          : `V1 piece ${s} longer${edit.ripple ? ', and what came after it moved along' : ''}.${along}`
    );
  };
  /** One end of a piece of V1 fading for `seconds`; 0 takes it off. */
  const v1FadeSet = useRef((_piece: VideoSpan, _side: V1Fade['side'], _seconds: number) => {});
  v1FadeSet.current = (piece, side, seconds) => {
    const { fades: _was, ...rest } = v1;
    const fades = setFade(cleanFades(v1.fades), piece, side, seconds);
    onMainTransformChange?.({ ...rest, ...(fades.length > 0 && { fades }) }, v1Keys);
  };
  /** An edge of the picked piece moved `d` seconds. */
  const nudgeV1 = (kind: 'start' | 'end', d: number) => {
    if (!v1PickNow) return;
    const asked: EdgeEdit = { kind, at: v1PickNow.start };
    const result = editEdge(pieces, duration, asked, d);
    if (result) v1Edge.current(asked, result);
    else setEditNote(kind === 'start' ? 'The start of this piece cannot go further that way.' : 'The end of this piece cannot go further that way.');
  };
  /** What V1's edges land on, each by its name. */
  const v1EdgeMarks = useRef((): SnapMark[] | null => null);
  v1EdgeMarks.current = () =>
    snap ? [{ t: clock.getLiveTime?.() ?? clock.currentTime, name: 'playhead' }, ...inserts.flatMap((c) => [{ t: c.start, name: 'clip start' }, { t: videoInsertEnd(c, insertLimit), name: 'clip end' }]), ...snapMarks.current()] : null;
  const wholePickedRef = useRef((): boolean => false);
  const v1Ops = useRef({ trim: (_edge: 'start' | 'end'): boolean => false, remove: (_close: boolean): boolean => false, gap: null as VideoSpan | null, split: (_at: number): boolean => false, toggle: (): boolean => false, join: (_at?: number): boolean => false, pickAt: (_t: number) => {}, picked: null as VideoSpan | null });
  v1Ops.current = {
    picked: v1PickNow,
    gap: gapPickNow,
    // Shift + [ or ]: the piece under the playhead starts or ends there; what is cut off leaves a gap, as Resolve's trim does.
    trim: (edge) => {
      if (!onArrangeV1 || !laneSeen.current('video', 'video')) return false;
      const rate = timecodeFps();
      const at = Math.round((clock.getLiveTime?.() ?? clock.currentTime) * rate) / rate;
      const piece = pieces.find((p) => at > p.start + 0.1 && at < p.end - 0.1);
      if (!piece) return false;
      const asked: EdgeEdit = { kind: edge, at: piece.start };
      const result = editEdge(pieces, duration, asked, at - (edge === 'start' ? piece.start : piece.end));
      if (!result || piece.removed) return false;
      const [from, to] = edge === 'start' ? [piece.start, at] : [at, piece.end];
      v1Edge.current(asked, result);
      setEditNote(`V1 ${edge === 'start' ? 'starts' : 'ends'} at the playhead there: ${(to - from).toFixed(1)} s left empty. Drag the edge back out to bring it back, or click the gap and press Delete to close it.${along}`);
      return true;
    },
    remove: (close) => {
      if (!onArrangeV1) return false;
      if (gapPickNow) {
        arrange(rippleMap(gapPickNow.start, gapPickNow.end), 'Close a gap on V1', null);
        setEditNote(`Gap closed: what came after it is ${(gapPickNow.end - gapPickNow.start).toFixed(1)} s earlier.${along}`);
        return true;
      }
      const piece = pieces.find((p) => v1PickNow && Math.abs(p.start - v1PickNow.start) < 1e-3);
      // One left out of the MP4 comes back with Delete, as it went.
      if (!piece || !inPieces || (piece.removed && !close)) return false;
      if (pieces.length < 2) {
        setEditNote('This is the last piece of V1: it stays.');
        return true;
      }
      const seconds = (piece.end - piece.start).toFixed(1);
      arrange((close ? rippleMap : liftMap)(piece.start, piece.end), close ? 'Ripple delete a piece of V1' : 'Delete a piece of V1', close ? null : { start: piece.start, end: piece.end });
      setEditNote(
        close
          ? `Piece deleted: what came after it is ${seconds} s earlier.${along}`
          : inserts.some((c) => onV1(c) && c.start < piece.end && videoInsertEnd(c, Infinity) > piece.start)
            ? `Piece deleted; the other files on V1 there stay, and the rest of it is empty (black in the MP4). Click a gap and press Delete to close it.${along}`
            : `Piece deleted, ${seconds} s left empty (black in the MP4). Delete again closes it.${along}`
      );
      return true;
    },
    split: (at) => {
      const rate = timecodeFps();
      const t = Math.round(at * rate) / rate;
      const run = runAt(v1Runs, t);
      const next = run && t > run.at + 0.04 && t < run.at + run.to - run.from - 0.04 ? splitV1(trimNow, t, length) : null;
      if (!next) return false;
      saveTrim(next);
      setEditNote(`V1 cut at ${formatTimecode(t)}: drag a piece to move it, Delete takes it off, Shift + Delete closes the gap too.`);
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
          : `Left out: ${formatTimecode(piece.start)} – ${formatTimecode(piece.end)} is not in the MP4 or DaVinci. The timeline keeps it, and nothing moves.`
      );
      return true;
    },
    join: (at) => {
      // The cut asked for, else the picked piece's right edge, else its left one.
      const tries = at !== undefined ? [at] : v1PickNow ? [v1PickNow.end, v1PickNow.start] : [];
      // A cut the video runs on through, kept apart only by its sound: the sound meets there again, and the cut goes.
      for (const t of tries) {
        const n = pieces.findIndex((p, i) => pieces[i + 1] && Math.abs(p.end - t) < 0.04 && Math.abs(pieces[i + 1].start - p.end) < 1e-3 && Math.abs(p.from + p.end - p.start - pieces[i + 1].from) < 2e-3);
        if (n < 0 || !(pieces[n].so || pieces[n + 1].si) || pieces[n].removed !== pieces[n + 1].removed || !whole) continue;
        const splits = (trimNow.splits ?? []).filter((s) => Math.abs(s - t) > 0.04);
        const next: VideoTrim = { ...trimNow, splits: splits.length > 0 ? splits : undefined };
        saveSound(meetSound(pieces, duration, n), 'Join two pieces of V1', { videoTrim: isTrimmed(next, length) ? next : null });
        setV1Pick(null);
        setEditNote('V1 joined again at that cut, its sound with it.');
        return true;
      }
      for (const t of tries) {
        // Two pieces from different places in the video meet here: there is no cut to take away.
        if (!(trimNow.splits ?? []).some((s) => Math.abs(s - t) < 0.04) || v1Runs.some((r) => Math.abs(r.at - t) < 0.002 && r.at > 0)) continue;
        const next = joinV1(trimNow, t, length);
        if (next) {
          saveTrim(next);
          if (v1PickNow) setV1Pick(null);
          setEditNote('V1 joined again at that cut.');
          return true;
        }
      }
      if (tries.length > 0) setEditNote('Only two pieces that follow each other in the video, both in the MP4 or both left out of it, can be joined.');
      return tries.length > 0;
    },
    pickAt: (t) => {
      // Never cut, it is one piece: a click picks all of it.
      if (!onArrangeV1 && !trimNow.splits?.length) return;
      const piece = pieces.find((p) => t >= p.start && t < p.end);
      if (!piece) return;
      setV1Pick({ start: piece.start, end: piece.end });
      setFocus('main');
    },
  };
  snapMarks.current = () => [
    ...(markers ?? []).map((m) => ({ t: m.time, name: 'marker' })),
    ...(dubActions.current?.beats() ?? []).map((b) => ({ t: b.t, name: b.bar ? 'bar' : 'beat' })),
    ...v1CutTimes.map((t) => ({ t, name: 'V1 cut' })),
    ...gaps.flatMap((g) => [{ t: g.start, name: 'V1 gap' }, { t: g.end, name: 'V1 gap' }]),
    { t: v1End, name: 'V1 end' },
    ...(dubActions.current?.spans() ?? []).flatMap((s) => [{ t: s.start, name: 'dub start' }, { t: s.end, name: 'dub end' }]),
    ...captionsRef.current.flatMap((c) => [{ t: c.start, name: 'caption start' }, { t: c.end, name: 'caption end' }]),
    ...textsRef.current.flatMap((x) => [{ t: x.start, name: 'text start' }, { t: x.end, name: 'text end' }]),
  ];
  /** Ctrl + /: the In–Out range (else what is picked, else all of it) plays over and over. */
  const [loopOn, setLoopOn] = useState(false);
  const pickedSpan = (() => {
    if (focus === 'main') return v1PickNow;
    if (focus === 'clip' && insertLane.picked) return { start: insertLane.picked.start, end: videoInsertEnd(insertLane.picked, insertLimit) };
    if (focus === 'text') return textsNow.find((x) => x.id === selectedTextId) ?? null;
    if (focus === 'caption') return captions[picked] ?? null;
    return null;
  })();
  const loop = loopRange(trimNow, length, pickedSpan);
  const loopRef = useRef(loop);
  loopRef.current = loop;
  const lastLoop = useRef(0);
  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, (t) => {
    const { start, end } = loopRef.current;
    if (!loopOn || !clock.isPlaying || shuttleShown?.dir === -1 || end - start < 0.2) return;
    // A little early: at the very end of the timeline the player stops by itself.
    if (t < end - 0.05 && t > start - 0.3) return;
    if (performance.now() - lastLoop.current < 250) return;
    lastLoop.current = performance.now();
    quietly(() => onSeek(start));
  });
  // Playing (or J going back), the playhead jumps over a piece cut out, as the MP4 will.
  const removedRef = useRef(trimNow.removed);
  removedRef.current = trimNow.removed;
  const lastSkip = useRef(0);
  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, (t) => {
    if (!clock.isPlaying || !removedRef.current?.length) return;
    const to = skipRemoved(t, { start: 0, end: Infinity, removed: removedRef.current });
    if (to === t || performance.now() - lastSkip.current < 250) return;
    lastSkip.current = performance.now();
    quietly(() => onSeek(to));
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
    // No dub goes with them: they are where they are put, not where their words are said.
    const alone = new Set(moved);
    saveCaptions(next.map((c, n) => (alone.has(n) && !c.voice ? { ...c, placed: true } : c)));
  };
  /** Picks the caption at `index` of the list about to be saved, alone: the list on screen may be the old one for a moment. */
  const pickCaption = (index: number, cue: EditedSubtitle | undefined) => {
    pickToCome.current = cue ?? null;
    setMulti([]);
    setPicked(index);
    setFocus('caption');
  };
  /** What goes with the caption at `index` when it is moved: with Link on the dub lines under it, and every caption on them. */
  const captionAlong = (index: number): Pick<CaptionDrag, 'which' | 'goes'> & { spans: { start: number; end: number }[] } => {
    const list = captionsRef.current;
    const cue = list[index];
    const under = captionsLinked && onCaptionsWithDub ? dubActions.current?.linesUnder([{ from: cue.start, to: cue.end }]) : null;
    if (!under) return { which: [index], goes: null, spans: [] };
    const on = (c: EditedSubtitle) => under.spans.reduce((sum, s) => sum + Math.max(0, Math.min(c.end, s.end) - Math.max(c.start, s.start)), 0);
    return { which: list.flatMap((c, n) => (n === index || on(c) > (c.end - c.start) / 2 ? [n] : [])), goes: under.goes, spans: under.spans };
  };
  /** The caption at `index` moved by `by` seconds, with what goes along (captionAlong), or a copy of it put there: one step. */
  const putCaption = (index: number, which: number[], by: number, { copy = false, alone = false } = {}) => {
    const before = captionsRef.current;
    const words = captionWordsRef.current;
    const landed = (result: ReturnType<typeof moveCaptions>) => {
      const to = result.moved[which.indexOf(index)] ?? -1;
      pickCaption(to, result.cues[to]);
      if (result.covered > 0) setEditNote(`${result.covered === 1 ? 'The caption' : `${result.covered} captions`} under it ${result.covered === 1 ? 'is' : 'are'} gone: Ctrl + Z brings ${result.covered === 1 ? 'it' : 'them'} back.`);
      return result.cues;
    };
    if (copy) return saveCaptions(landed(moveCaptions(before, which, by, { copy, words })));
    if (!captionsLinked) return saveCaptions(landed(moveCaptions(keepCaptionVoice ? keepCaptionVoice(before, before, which) : before, which, by, { placed: true, words })));
    const cue = before[index];
    if (!alone && dubActions.current?.shiftUnder([{ from: cue.start, to: cue.end }], by, (got) => onCaptionsWithDub?.(landed(moveCaptions(before, which, got, { words }))))) return;
    saveCaptions(landed(moveCaptions(before, which, by, { placed: true, words })));
  };
  const nudgeCaption = useRef((_frames: number) => {});
  nudgeCaption.current = (frames) => {
    if (!captionsRef.current[picked] || drag.current) return;
    const { which, goes } = captionAlong(picked);
    // By keys it stops at the next caption; only a drag puts it over another.
    const { lo, hi } = shiftRange(which.map((n) => `s:${n}`));
    const asked = Math.max(lo, Math.min(hi, frames / timecodeFps()));
    const by = goes ? goes(asked) : asked;
    if (Math.abs(by) < 0.0005) return setEditNote(`The caption cannot go further that way: ${goes && Math.abs(asked) > 0.0005 ? 'another line of the dub' : frames < 0 && picked === 0 ? 'the timeline starts' : 'another caption'} is there.`);
    putCaption(picked, which, by, { alone: !goes });
  };

  // A drag on the caption lane: kept in refs, since the lane is drawn again on every move.
  const drag = useRef<CaptionDrag | null>(null);
  const captionsRef = useRef(captions);
  captionsRef.current = captions;
  const captionWordsRef = useRef(captionWords);
  captionWordsRef.current = captionWords;
  // A caption has no name, only a place in the list: when the list changes, by Undo or from another track, what was picked is found again.
  const pickToCome = useRef<EditedSubtitle | null>(null);
  const pickedCue = useRef<EditedSubtitle | null>(null);
  const listBefore = useRef(captions);
  useEffect(() => {
    if (drag.current) return;
    pickedCue.current = pickToCome.current ?? captionsRef.current[picked] ?? null;
  }, [picked]);
  useEffect(() => {
    const before = listBefore.current;
    listBefore.current = captions;
    if (before === captions) return;
    const was = pickToCome.current ?? pickedCue.current;
    pickToCome.current = null;
    if (picked >= 0 && was) {
      const at = pickedAgain(captions, was, picked);
      pickedCue.current = captions[at] ?? null;
      if (at !== picked) setPicked(at);
    }
    const keys = multiRef.current.map((key) => {
      const was = key.startsWith('s:') ? before[Number(key.slice(2))] : undefined;
      return was ? `s:${pickedAgain(captions, was, Number(key.slice(2)))}` : key;
    });
    if (keys.some((key, n) => key !== multiRef.current[n])) {
      const kept = [...new Set(keys)].filter((key) => key !== 's:-1');
      setMulti(kept.length > 1 ? kept : []);
    }
  }, [captions]);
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
  const adjustment = useRef<(start: number, end: number) => void>(() => {});
  /** A Library card's right-click menu (2026-12-19): the card, its kind and id, where to draw the menu. */
  const [cardMenu, setCardMenu] = useState<{ x: number; y: number; kind: string; id: string; el: HTMLElement } | null>(null);
  /** Opens it, the thing under it picked first (one of a group keeps the group); read through a ref from the lanes' memo. */
  const openLaneMenu = useRef((_menu: LaneMenuAt) => {});
  // Read at a press, which may come from an older render's handler.
  const snapRef = useRef(snap);
  snapRef.current = snap;
  /** What a caption's drag tells while it lasts. */
  const [captionTold, setCaptionTold] = useState<CaptionTold | null>(null);
  /** The press before this one on a caption, for a double-click: the lane holds the pointer, so the page sees none. */
  const captionPress = useRef({ index: -1, at: 0 });
  /** A caption held on its lane, as Resolve's: an edge or a cut by frames, the whole of it over whatever is there. */
  const captionDrag = {
    begin: (index: number, grip: CaptionGrip, e: React.PointerEvent<HTMLElement>, lane: Pick<LaneClock, 'timeAt'>, still: boolean) => {
      const list = captionsRef.current;
      const cue = list[index];
      const box = e.currentTarget.parentElement;
      if (!cue || !box) return;
      const copy = grip === 'move' && e.altKey && !still;
      const along = grip === 'move' && !copy ? captionAlong(index) : { which: [index], goes: null, spans: [] };
      // Nothing sticks to where it was, nor to what moves along.
      const stays = grip === 'move' ? [...along.which.flatMap((n) => [list[n].start, list[n].end]), ...along.spans.flatMap((s) => [s.start, s.end])] : [grip === 'start' || grip === 'rollStart' ? cue.start : cue.end];
      const own = captionWordsRef.current.filter((w) => (w.start + w.end) / 2 > cue.start && (w.start + w.end) / 2 < cue.end);
      const marks: SnapMark[] = [
        { t: 0, name: 'start' },
        { t: playheadRef.current, name: 'playhead' },
        ...snapMarks.current(),
        ...(grip !== 'move' && own.length > 0 ? [{ t: own[0].start, name: 'first word' }, { t: own[own.length - 1].end, name: 'last word' }] : []),
      ].filter((m) => !stays.some((t) => Math.abs(t - m.t) < 0.002));
      drag.current = { lane: box, index, grip, still, copy, t0: lane.timeAt(e.clientX), x0: e.clientX, moved: false, marks, which: along.which, goes: along.goes, by: 0, next: null };
      box.setPointerCapture(e.pointerId);
      box.style.cursor = CAPTION_CURSOR[grip];
      // What is picked is this one, as it is now: the list may change under it when it is let go.
      pickToCome.current = null;
      pickedCue.current = cue;
      setPicked(index);
      setFocus('caption');
      const [left, right] = [String(index), String(index + 1)];
      pickEdge(
        grip === 'start' ? { owner: 'caption', left: null, right: left }
          : grip === 'end' ? { owner: 'caption', left, right: null }
            : grip === 'rollEnd' ? { owner: 'caption', left, right }
              : grip === 'rollStart' ? { owner: 'caption', left: String(index - 1), right: left }
                : null
      );
    },
    move: (e: React.PointerEvent<HTMLElement>, lane: Pick<LaneClock, 'timeAt'>) => {
      const d = drag.current;
      if (!d) return;
      // Let go where nobody heard it.
      if (!(e.buttons & 1)) return captionDragRef.current.end(false);
      if (d.still) return;
      if (!d.moved && Math.abs(e.clientX - d.x0) < DRAG_PX) return;
      d.moved = true;
      const list = captionsRef.current;
      const cue = list[d.index];
      if (!cue) return;
      const fps = timecodeFps();
      const dt = lane.timeAt(e.clientX) - d.t0;
      const perPx = Math.abs(lane.timeAt(e.clientX + 1) - lane.timeAt(e.clientX)) || 0.01;
      // Alt at an edge: no snap for now. On the whole caption it makes a copy.
      const near = (edges: number[]) => (snapRef.current && !(e.altKey && d.grip !== 'move') ? nearestMark(edges, d.marks, SNAP_PX * perPx) : null);
      if (d.grip === 'move') {
        const hit = near([cue.start + dt, cue.end + dt]);
        // Inside the timeline: past its end nobody would find it again.
        const room = Math.max(0, total - Math.max(...d.which.map((n) => list[n].end)));
        const asked = Math.max(-Math.min(...d.which.map((n) => list[n].start)), Math.min(room, hit ? dt + hit.by : Math.round(dt * fps) / fps));
        const by = d.goes ? d.goes(asked) : asked;
        const held = Math.abs(by - asked) > 0.5 / fps;
        const result = moveCaptions(list, d.which, by, { copy: d.copy, words: captionWordsRef.current });
        d.by = by;
        setDraft(result.cues);
        setPicked(result.moved[d.which.indexOf(d.index)] ?? d.index);
        setCaptionTold({
          told: {
            x: e.clientX,
            y: e.clientY,
            side: 'cut',
            by,
            note: held ? 'another line of the dub is here' : result.covered > 0 ? `over ${result.covered === 1 ? 'a whole caption: it goes' : `${result.covered} whole captions: they go`}` : hit?.mark.name ?? (d.copy ? 'a copy' : null),
            stuck: held || result.covered > 0,
          },
          at: hit && !held ? hit.mark.t : null,
          reach: null,
        });
        return;
      }
      const edge = d.grip === 'start' || d.grip === 'rollStart' ? 'start' : 'end';
      const rolls = d.grip === 'rollStart' || d.grip === 'rollEnd';
      const was = cue[edge];
      const hit = near([was + dt]);
      const to = hit ? hit.mark.t : Math.abs(dt * fps) < 0.5 ? was : Math.round((was + dt) * fps) / fps;
      const attempt = (t: number) => (rolls ? rollCaptions(list, edge === 'end' ? d.index : d.index - 1, t) : null) ?? trimCaption(list, d.index, edge, t, total);
      const { cues: next, at } = attempt(to);
      const short = Math.abs(at - to) > 0.5 / fps;
      const out = edge === 'end' ? to > at : to < at;
      const ends = rolls ? [attempt(-1e6).at, attempt(1e6).at] : [attempt(edge === 'end' ? 1e6 : -1e6).at, at];
      d.by = at - was;
      d.next = next;
      setDraft(next);
      setCaptionTold({
        told: {
          x: e.clientX,
          y: e.clientY,
          side: rolls ? 'cut' : edge,
          by: at - was,
          ...(!rolls && { length: next[d.index].end - next[d.index].start }),
          note: !short ? hit?.mark.name ?? null : rolls || !out || captionsMeet(list, edge === 'end' ? d.index : d.index - 1) ? 'no shorter than this' : edge === 'end' ? (list[d.index + 1] ? 'the next caption is here' : 'the timeline ends here') : d.index > 0 ? 'the caption before is here' : 'the timeline starts here',
          stuck: short,
        },
        at: short || hit ? at : null,
        reach: Math.max(...ends) - Math.min(...ends) > 1e-3 ? { from: Math.min(...ends), to: Math.max(...ends) } : null,
      });
    },
    end: (keep: boolean, now = 0) => {
      const d = drag.current;
      if (!d) return;
      drag.current = null;
      d.lane.style.cursor = '';
      setDraft(null);
      setCaptionTold(null);
      if (!keep || !d.moved || Math.abs(d.by) < 0.0005) {
        pickedCue.current = captionsRef.current[d.index] ?? null;
        setPicked(d.index);
        if (!keep || d.moved) return;
        // A click only picks it, as Resolve's: the playhead stays where it is to be cut. Twice: the playhead goes to it.
        const last = captionPress.current;
        const twice = last.index === d.index && now - last.at < 400;
        captionPress.current = { index: twice ? -1 : d.index, at: now };
        if (twice) onSeek(captionsRef.current[d.index]?.start ?? 0);
        return;
      }
      if (d.grip === 'move') putCaption(d.index, d.which, d.by, { copy: d.copy, alone: !d.goes });
      else if (d.next && d.next !== captionsRef.current) saveCaptions(d.next);
    },
  };
  const captionDragRef = useRef(captionDrag);
  captionDragRef.current = captionDrag;
  useEffect(() => {
    // Another window in front, or the lane gone: nothing is held any more, and the keys are everyone's again.
    const letGo = () => {
      captionDragRef.current.end(false);
      textDragRef.current.end(false);
    };
    window.addEventListener('blur', letGo);
    return () => window.removeEventListener('blur', letGo);
  }, []);
  /** A text held on its lane, as the captions: an edge or a cut by frames, the whole of it in time and, on T1 and T2, up or down. */
  const textDragNow = {
    begin: (item: TextItem, grip: CaptionGrip, e: React.PointerEvent<HTMLElement>, lane: Pick<LaneClock, 'timeAt'>) => {
      const box = e.currentTarget.parentElement;
      if (!box) return;
      const list = textsRef.current;
      const mate = grip === 'rollStart' ? textMeeting(list, item, 'start') : grip === 'rollEnd' ? textMeeting(list, item, 'end') : null;
      const stays = grip === 'move' ? [item.start, item.end] : [grip === 'start' || grip === 'rollStart' ? item.start : item.end];
      const marks: SnapMark[] = [{ t: 0, name: 'start' }, { t: playheadRef.current, name: 'playhead' }, ...snapMarks.current()].filter((m) => !stays.some((t) => Math.abs(t - m.t) < 0.002));
      const copy = grip === 'move' && e.altKey && !item.copy && !item.kinetic ? crypto.randomUUID() : null;
      textDrag.current = { lane: box, id: item.id, grip, t0: lane.timeAt(e.clientX), x0: e.clientX, y0: e.clientY, moved: false, marks, mate: mate?.id ?? null, copy, lifts: grip === 'move' && !copy && !item.screen && !item.sub2 && !item.copy && !item.kinetic, next: null, covered: 0, pick: item.id };
      box.setPointerCapture(e.pointerId);
      box.style.cursor = CAPTION_CURSOR[grip];
      setSelectedTextId(item.id);
      setFocus('text');
      pickEdge(
        grip === 'start' ? { owner: 'text', left: null, right: item.id }
          : grip === 'end' ? { owner: 'text', left: item.id, right: null }
            : grip === 'rollEnd' ? { owner: 'text', left: item.id, right: mate?.id ?? null }
              : grip === 'rollStart' ? { owner: 'text', left: mate?.id ?? null, right: item.id }
                : null
      );
    },
    move: (e: React.PointerEvent<HTMLElement>, lane: Pick<LaneClock, 'timeAt'>) => {
      const d = textDrag.current;
      if (!d) return;
      // Let go where nobody heard it.
      if (!(e.buttons & 1)) return textDragRef.current.end(false);
      const dy = e.clientY - d.y0;
      if (!d.moved && Math.abs(e.clientX - d.x0) < DRAG_PX && !(d.lifts && Math.abs(dy) >= DRAG_PX)) return;
      d.moved = true;
      const list = textsRef.current;
      const item = list.find((t) => t.id === d.id);
      if (!item) return;
      const fps = timecodeFps();
      const dt = lane.timeAt(e.clientX) - d.t0;
      const perPx = Math.abs(lane.timeAt(e.clientX + 1) - lane.timeAt(e.clientX)) || 0.01;
      // Alt at an edge: no snap for now. On the whole text it makes a copy.
      const near = (edges: number[]) => (snapRef.current && !(e.altKey && d.grip !== 'move') ? nearestMark(edges, d.marks, SNAP_PX * perPx) : null);
      if (d.grip === 'move') {
        // Past most of a lane's height down from T1 (or up from T2), it lands on the other lane when let go.
        const flip = d.lifts && (item.behind ? dy < -TEXT_LANE_HEIGHT * 0.8 : dy > TEXT_LANE_HEIGHT * 0.8);
        if (d.lifts) setTextLift(flip ? { id: d.id, behind: !item.behind } : null);
        const sideways = Math.abs(e.clientX - d.x0) >= DRAG_PX;
        const hit = sideways ? near([item.start + dt, item.end + dt]) : null;
        const by = Math.max(-item.start, Math.min(Math.max(0, length - item.end), !sideways ? 0 : hit ? dt + hit.by : Math.round(dt * fps) / fps));
        const result = moveText(list, d.id, by, { ...(d.copy && { copy: d.copy }) });
        // On the other lane only once it is let go: until then it is drawn lifted from its own.
        d.next = flip ? moveText(result.texts, d.id, 0, { behind: !item.behind }).texts : result.texts;
        d.covered = result.covered;
        d.pick = d.copy && Math.abs(by) >= 0.0005 ? d.copy : d.id;
        setTextDraft(result.texts);
        setSelectedTextId(d.pick);
        setTextTold({
          id: d.pick,
          told: { x: e.clientX, y: e.clientY, side: 'cut', by, note: result.covered > 0 ? `over ${result.covered === 1 ? 'a whole subtitle: it goes' : `${result.covered} whole subtitles: they go`}` : flip ? (item.behind ? 'to T1: in front' : 'to T2: behind the person') : hit?.mark.name ?? (d.copy ? 'a copy' : null), stuck: result.covered > 0 },
          at: hit ? hit.mark.t : null,
          reach: null,
        });
        return;
      }
      const edge = d.grip === 'start' || d.grip === 'rollStart' ? 'start' : 'end';
      const was = item[edge];
      const hit = near([was + dt]);
      const to = hit ? hit.mark.t : Math.abs(dt * fps) < 0.5 ? was : Math.round((was + dt) * fps) / fps;
      const mate = d.mate ? list.find((t) => t.id === d.mate) : undefined;
      const attempt = (t: number) => (mate ? (edge === 'end' ? rollTexts(list, item, mate, t) : rollTexts(list, mate, item, t)) : trimText(list, d.id, edge, t));
      const { texts: next, at } = attempt(to);
      const now = next.find((t) => t.id === d.id)!;
      const short = Math.abs(at - to) > 0.5 / fps;
      const out = edge === 'end' ? to > at : to < at;
      const ends = mate ? [attempt(-1e6).at, attempt(1e6).at] : [attempt(edge === 'end' ? 1e6 : -1e6).at, at];
      d.next = next;
      setTextDraft(next);
      setTextTold({
        id: d.id,
        told: {
          x: e.clientX,
          y: e.clientY,
          side: mate ? 'cut' : edge,
          by: at - was,
          ...(!mate && { length: now.end - now.start }),
          note: !short ? hit?.mark.name ?? null : edge === 'start' && at < 0.001 ? 'the timeline starts here' : mate || !out || textMeeting(list, item, edge) ? 'no shorter than this' : 'the next subtitle is here',
          stuck: short,
        },
        at: short || hit ? at : null,
        reach: Math.max(...ends) - Math.min(...ends) > 1e-3 ? { from: Math.min(...ends), to: Math.max(...ends) } : null,
      });
    },
    end: (keep: boolean, now = 0) => {
      const d = textDrag.current;
      if (!d) return;
      textDrag.current = null;
      d.lane.style.cursor = '';
      setTextDraft(null);
      setTextLift(null);
      setTextTold(null);
      if (!keep || !d.moved || !d.next || d.next === textsRef.current) {
        setSelectedTextId(d.id);
        if (!keep || d.moved) return;
        const twice = textPress.current.id === d.id && now - textPress.current.at < 400;
        textPress.current = { id: twice ? '' : d.id, at: now };
        if (twice && textsRef.current.find((t) => t.id === d.id)?.comp) openInMotion.current(d.id);
        return;
      }
      setSelectedTextId(d.pick);
      if (d.covered > 0) setEditNote(`${d.covered === 1 ? 'The subtitle' : `${d.covered} subtitles`} under it ${d.covered === 1 ? 'is' : 'are'} gone: Ctrl + Z brings ${d.covered === 1 ? 'it' : 'them'} back.`);
      onTextsChange([...d.next].sort((a, b) => a.start - b.start));
    },
  };
  const textDragRef = useRef(textDragNow);
  textDragRef.current = textDragNow;
  /** A text cut at `t`, its second half picked; says why when it cannot be. */
  const splitTextAt = useRef((_id: string, _t: number) => {});
  splitTextAt.current = (id, t) => {
    const item = textsRef.current.find((x) => x.id === id);
    if (!item) return;
    const second = crypto.randomUUID();
    const halves = splitText(item, t, second);
    if (!halves) return setEditNote(!textCuts(item) ? 'This text has an animation that runs from its start, so it cannot be cut in two. Drag its edges instead.' : t <= item.start || t >= item.end ? 'Put the playhead inside the picked text to cut it there.' : 'Too close to the edge of the text to cut there.');
    onTextsChange(textsRef.current.flatMap((x) => (x.id === id ? halves : [x])));
    setMulti([]);
    setSelectedTextId(second);
    setFocus('text');
  };
  const joinTextAt = (id: string) => {
    const next = joinTexts(textsRef.current, id);
    if (!next) return setEditNote(textsRef.current.find((t) => t.id === id)?.sub2 ? 'The last subtitle has no next one to join.' : 'Only two halves of one cut join: no other half of this text starts where it ends.');
    setMulti([]);
    onTextsChange(next);
  };
  /** The edge or cut picked on the texts, moved by frames or taken out. */
  const textEdge = useEdgePick('text', {
    step: ({ left, right }, frames) => {
      const list = textsRef.current;
      const [a, b] = [list.find((t) => t.id === left), list.find((t) => t.id === right)];
      if ((left && !a) || (right && !b) || textDrag.current) return false;
      const d = frames / timecodeFps();
      if (a && b && textMeeting(list, a, 'end')?.id !== b.id) return false;
      const done = a && b ? rollTexts(list, a, b, b.start + d) : trimText(list, (a ?? b)!.id, a ? 'end' : 'start', (a ? a.end : b!.start) + d);
      if (done.texts === list) setEditNote(`${a && b ? 'The cut' : a ? 'The end' : 'The start'} cannot go further that way.`);
      else onTextsChange([...done.texts].sort((x, y) => x.start - y.start));
      return true;
    },
    join: ({ left, right }) => {
      const a = textsRef.current.find((t) => t.id === left);
      if (!a || textMeeting(textsRef.current, a, 'end')?.id !== right || textDrag.current) return false;
      const before = textsRef.current;
      joinTextAt(a.id);
      // Nothing stays picked: a second Delete would take the whole text.
      if (joinTexts(before, a.id)) {
        setSelectedTextId(null);
        dubActions.current?.unpick();
        pickEdge(null);
      }
      return true;
    },
  });
  /** The edge or cut picked on the captions, moved by frames or taken out. */
  const captionEdge = useEdgePick('caption', {
    step: ({ left, right }, frames) => {
      const list = captionsRef.current;
      const n = Number(left ?? right);
      if (!list[n] || drag.current) return false;
      const edge = left !== null ? 'end' : 'start';
      const to = list[n][edge] + frames / timecodeFps();
      const done = left !== null && right !== null ? rollCaptions(list, n, to) : trimCaption(list, n, edge, to, total);
      if (!done) return false;
      if (done.cues === list) setEditNote(`${left !== null && right !== null ? 'The cut' : edge === 'end' ? 'The end' : 'The start'} cannot go further that way.`);
      else saveCaptions(done.cues);
      return true;
    },
    join: ({ left }) => {
      const n = Number(left);
      if (!captionsMeet(captionsRef.current, n) || drag.current) return false;
      captionOps.current.join(n);
      // Nothing stays picked: a second Delete would take the whole caption.
      pickCaption(-1, undefined);
      dubActions.current?.unpick();
      pickEdge(null);
      return true;
    },
  });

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
      if (now !== 'text' || !id || dubActions.current?.stretchPicked() || dubActions.current?.headKey(e)) return;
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
      // A second Delete is for nothing: a dub line picked before the text is not what the user sees picked.
      dubActions.current?.unpick();
      setFocus(null);
    },
  };

  // Texts behind the person: where they are, whether a person is there, and what the picture cuts them from.
  const personSpans = useBehindSpans(textsNow);
  // Looks on the person or behind them need the same cuts, made ahead with the texts'.
  const cutSpans = useMemo(() => joinSpans([...personSpans, ...personPasses(looks)]), [personSpans, looks]);
  const { checks: personChecks, version: personVersion } = usePersonPrepare(video.url, cutSpans, playheadRef.current, runs);
  const personCut = useMemo<PersonCut>(
    () => ({ video: () => stageRef.current?.querySelector<HTMLVideoElement>('video:not([data-standby])') ?? null, url: video.url, version: personVersion, videoSize, frame, on: personOn, showCut, move: v1, moveKeys: v1Keys, moment: (t) => v1SourceAt(runs, v1SourceTime(v1.fx, t).t) }),
    [video.url, personVersion, videoSize, frame, personOn, showCut, v1, v1Keys, runs]
  );

  /** Say it (AI tools): a text's animation said in words; its draft shows on the picture and T1 while the page is open, and joins the project when kept. */
  const sayIt = useSayIt({
    texts: textsNow,
    picked: focus === 'text' ? (textsNow.find((t) => t.id === selectedTextId) ?? null) : null,
    playhead: clock.currentTime,
    length,
    aspect: () => {
      const size = frame.ratio !== 'source' && videoSize ? cropSize(videoSize, frame.ratio) : videoSize;
      return size ? size.width / size.height : aspect || 16 / 9;
    },
    onSeek,
    onTextsChange: (next) => onTextsChange(next),
    onKept: (id) => {
      setSelectedTextId(id);
      setFocus('text');
    },
  });
  /** Story (AI tools): a film planned from raw footage, on a timeline of its own. */
  const story = useStory({
    desk: storyDesk,
    open: panels.story,
    videoName: video.name,
    videoFile,
    sourceAspect: videoSize ? videoSize.width / videoSize.height : aspect || 16 / 9,
    media,
    onMediaChange,
    playhead: clock.currentTime,
    playing: clock.isPlaying,
    onSeek,
    onPickText: (id) => {
      setSelectedTextId(id);
      setFocus('text');
    },
    onPickClip: (id) => insertLane.pick(id),
  });
  const storyOpen = Boolean(story.film);
  /** Chat (docs/chat-box-mock.html, Mock A): pictures and words said, made as drafts, kept as one step. */
  const chatLines = useMemo<ChatLine[]>(() => {
    const voice = script?.dubbed ? 'dub' : 'original';
    const said = (script?.lines ?? []).map((l, n) => {
      const words = l[voice];
      return { n: n + 1, start: words[0]?.start ?? l.start, end: words.at(-1)?.end ?? l.end, text: words.map((w) => w.text).join(l.tight && voice === 'original' ? '' : ' ').trim() };
    }).filter((l) => l.text && l.end > l.start);
    return said.length ? said : captions.map(({ start, end, text }, n) => ({ n: n + 1, start, end, text: text.replace(/\s+/g, ' ').trim() })).filter((l) => l.text);
  }, [script?.lines, script?.dubbed, captions]);
  const shownOver = (t: number) =>
    visibleInserts(inserts, videoTracks).filter((c) => !c.off && c.still !== 'blur' && c.start <= t && t < videoInsertEnd(c, insertLimit)).sort((a, b) => insertTrack(b) - insertTrack(a))[0] ?? null;
  /** The moving picture shown at `t`: the video clip on top there, else V1 through the Frame; its look is left out, as the look lies over the new picture too. */
  const takeChatFrame = async (t: number): Promise<FrameShot> => {
    const top = shownOver(t);
    if (top) {
      const url = URL.createObjectURL(playFile(top.file));
      try {
        return { file: await frameFromVideo(url, insertFileTime(top, t), 1920), t, look: { transform: transformAt(clipTransform(top), top.keys, t - keyBase(top)), ...(top.crop ? { crop: top.crop } : {}) } };
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    const at = v1SourceAt(runs, v1SourceTime(v1.fx, t).t);
    if (at === null || at === undefined) throw new Error('V1 shows nothing at the playhead.');
    const el = await openHiddenVideo(video.url);
    try {
      await seekVideo(el, at);
      const size = { width: el.videoWidth, height: el.videoHeight };
      const win = frame.ratio !== 'source' ? cropSize(size, frame.ratio) : null;
      const blob = await snapshotPng(el, win && { ...cropOrigin(size, win, centreAt(frame, t)), ...win }, null, transformAt(v1, v1Keys, t));
      return { file: new File([blob], `Frame ${t.toFixed(2)}.png`, { type: 'image/png' }), t, look: {} };
    } finally {
      el.removeAttribute('src');
      el.load();
    }
  };
  const chatTop = panels.chat ? shownOver(clock.currentTime) : null;
  const canTakeFrame = chatTop ? !chatTop.still : Boolean(video.url) && !videoTracks?.v1Off && (v1SourceAt(runs, clock.currentTime) ?? null) !== null;
  const chat = useEditChat({
    projectId: projectId ?? projectName ?? 'project',
    place: {
      clips: inserts,
      texts: textsNow,
      tracks: videoTracks,
      length: insertLimit,
      aspect: (() => {
        const size = frame.ratio !== 'source' && videoSize ? cropSize(videoSize, frame.ratio) : videoSize;
        return size ? size.width / size.height : aspect || 16 / 9;
      })(),
      playhead: clock.currentTime,
      lines: chatLines,
    },
    pickedId: focus === 'clip' ? (insertLane.picked?.id ?? null) : focus === 'text' ? selectedTextId : null,
    takeFrame: canTakeFrame ? takeChatFrame : null,
    whole: whole || null,
    timeline: length,
    onSeek,
    onKeep: (clips, nextTexts, last, format) => {
      const texts = graphicsNow.current.length ? refitCopies(nextTexts, graphicsNow.current) : nextTexts;
      // One step however much it is, so one Ctrl + Z takes all of it back.
      if (whole) whole.apply((job) => ({ updates: { ...(clips !== inserts && updateVideoInserts(job, clips, insertLimit, [], { linked: true })), ...(nextTexts !== textsNow && { videoTexts: texts }), ...(format && job.videoFormat && { videoFormat: { ...job.videoFormat, kept: true } }) } }), 'Chat');
      else {
        if (clips !== inserts) onInsertsChange(clips, insertLimit, undefined, { linked: true });
        if (nextTexts !== textsNow) onTextsChange(nextTexts);
      }
      if (last?.kind === 'text') {
        setSelectedTextId(last.id);
        setFocus('text');
      } else if (last) insertLane.pick(last.id);
    },
  });
  pickChatDraft.current = chat.pick;
  const chatDraft = panels.chat ? chat.picked : null;
  // Something of the project picked: the Inspector is for that again.
  const projectPick = focus === 'clip' ? `c${insertLane.picked?.id}` : focus === 'text' ? `t${selectedTextId}` : focus ? `${focus}${picked}${selectedLookId}` : '';
  useEffect(() => {
    if (projectPick && chatStore.get().picked) chatStore.set({ picked: null });
  }, [projectPick]);
  const [chatCompare, setChatCompare] = useState(false);
  const chatMarking = panels.chat && chat.state.marking;
  // The draft picked is brought into sight among the tracks: up or down in its own list only.
  useEffect(() => {
    if (!panels.chat || !chatPicked) return;
    const bar = document.querySelector<HTMLElement>(`[data-chat-draft="${CSS.escape(chatPicked)}"]`);
    let list = bar?.parentElement ?? null;
    while (list && !(list.scrollHeight > list.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(list).overflowY))) list = list.parentElement;
    if (!bar || !list) return;
    const at = bar.getBoundingClientRect();
    const box = list.getBoundingClientRect();
    if (at.top < box.top) list.scrollTop -= box.top - at.top + 4;
    else if (at.bottom > box.bottom) list.scrollTop += at.bottom - box.bottom + 4;
  }, [panels.chat, chatPicked, chatShown.length]);
  useEffect(() => {
    if (!chatMarking) return;
    const stop = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      chatStore.set({ marking: false });
    };
    window.addEventListener('keydown', stop, true);
    return () => window.removeEventListener('keydown', stop, true);
  }, [chatMarking, chatStore]);
  const chatTexts = useMemo(() => chatShown.flatMap((d) => (d.kind === 'text' ? [d.item] : [])), [chatShown]);
  const chatHides = useMemo(() => new Set(chatTexts.map((t) => t.id)), [chatTexts]);
  const sayDraft = panels.say ? sayIt.draft : null;
  const sayHides = panels.say ? sayIt.hides : null;
  const lanes = useMemo<ExtraLane[]>(() => {
    const videoLane = (laneClock: LaneClock) => {
      const { pct, windowSeconds, onScreen, timeAt } = laneClock;
      const cutLook = { background: 'repeating-linear-gradient(135deg, rgba(10,11,13,0.82) 0 6px, rgba(10,11,13,0.6) 6px 12px)' };
      return (
      <>
        <FilmStrip clock={laneClock} thumbs={thumbs} duration={duration} runs={pieces.map((p) => ({ at: p.start, from: p.from, to: p.from + p.end - p.start }))} aspect={videoSize ? videoSize.width / videoSize.height : 16 / 9} name={video.name} view={laneView} />
        {inPieces && (
          <V1Pieces
            clock={laneClock}
            pieces={pieces}
            others={ownOnV1}
            gaps={gaps}
            picked={v1PickNow}
            pickedGap={gapPickNow}
            marks={() => v1Marks.current()}
            onPick={(piece) => {
              groupApi.current.marquee([], false);
              setV1Pick({ start: piece.start, end: piece.end });
              setFocus('main');
            }}
            onPickGap={(gap) => {
              groupApi.current.marquee([], false);
              setV1Pick(gap);
              setFocus('main');
            }}
            onMove={(piece, drop) => v1Move.current(piece, drop)}
            onMenu={(e, at) => {
              e.preventDefault();
              openLaneMenu.current({ x: e.clientX, y: e.clientY, t: timeAt(e.clientX), kind: 'v1', ...at });
            }}
            onDragAll={(x) => {
              if (!wholePickedRef.current() || !dubActions.current?.allPicked()) return false;
              dubActions.current.leadDrag(x);
              return true;
            }}
          />
        )}
        {duration > 0 && !inPieces && (
          // V1 is the original, with its sound, the dub and the captions lined up on it: dragging it moves all of them, as
          // linked clips move in Resolve (the lead-in to the right; past none to the left cuts its start). A click does nothing more.
          <div
            className="absolute top-0 bottom-0 z-[5] touch-none"
            style={{ left: `${pct(0)}%`, width: `${pct(v1End) - pct(0)}%` }}
            title={'Click to pick it, and drag its edges to trim it\nDrag to move the whole timeline: the video, its sound, the dub and the captions together · B or Ctrl + B cuts V1'}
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
            className="absolute inset-0 z-[8]"
            onPointerDown={(e) => {
              e.stopPropagation();
              if (!v1Ops.current.split(bladeT.current ?? timeAt(e.clientX))) setEditNote('V1 is cut there already, or has nothing there.');
            }}
          >
            {pieces.filter((p) => onScreen(p.start, p.end)).map((p) => (
              <span key={`blade${p.start}`} data-blade="" className="absolute inset-y-0" style={{ left: `${pct(p.start)}%`, width: `${pct(p.end) - pct(p.start)}%` }} />
            ))}
          </div>
        )}
        {/* V1's pieces cut out: struck through where they stay on the timeline. */}
        {pieces.filter((p) => p.removed && onScreen(p.start, p.end)).map((p) => (
          <span
            key={`out${p.start}`}
            className="absolute top-0 bottom-0 z-[6] pointer-events-none flex items-center justify-center overflow-hidden"
            style={{ ...cutLook, left: `${pct(p.start)}%`, width: `${pct(p.end) - pct(p.start)}%`, boxShadow: 'inset 0 0 0 1px rgba(244,63,94,0.55)' }}
          >
            <span className="px-1 rounded bg-black/70 text-[10px] font-semibold text-rose-200 whitespace-nowrap">Left out</span>
          </span>
        ))}
        {/* The picked piece, outlined. */}
        {v1Pick && v1PickNow && onScreen(v1Pick.start, v1Pick.end) && (
          <span
            className="absolute top-0 bottom-0 z-[7] pointer-events-none rounded-[3px] ring-2 ring-inset ring-amber-300"
            style={{ left: `${pct(v1Pick.start)}%`, width: `${pct(v1Pick.end) - pct(v1Pick.start)}%` }}
          />
        )}
        {/* The cuts: a white line each; a double-click joins the two pieces again. */}
        {v1CutTimes.filter((t) => onScreen(t - 0.5, t + 0.5)).map((t) => (
          <span
            key={`cut${t}`}
            className={`absolute top-0 bottom-0 z-[7] w-2 -ml-1 flex justify-center cursor-default group/cut ${onArrangeV1 ? 'pointer-events-none' : ''}`}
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
        {/* Heavy to play (the person cut out, steadied): amber along the top, green where a render plays. */}
        {pieces.filter((p) => !p.removed && onScreen(p.start, p.end)).map((p) => {
          const state = v1RenderOps.current.state(p);
          const share = v1RenderOps.current.share(p);
          if (state === 'none' && share === null && !v1RenderOps.current.heavy(p)) return null;
          const box = { left: `${pct(p.start)}%`, width: `${pct(p.end) - pct(p.start)}%` };
          return (
            <React.Fragment key={`render${p.start}`}>
              <span data-v1-render={state} aria-hidden="true" className={`absolute top-0 h-[3px] z-[8] pointer-events-none ${state === 'ready' ? 'bg-emerald-400' : 'bg-orange-400'}`} style={box} />
              {share !== null && (
                <span className="absolute inset-y-0 z-[8] bg-slate-950/70 pointer-events-none overflow-hidden" style={box}>
                  <span className="absolute inset-y-0 left-0 bg-emerald-400/35 border-r-2 border-emerald-300" style={{ width: `${share * 100}%` }} />
                  <span className="absolute inset-0 grid place-items-center text-[11px] font-mono text-emerald-50 whitespace-nowrap">Rendering {Math.round(share * 100)} %</span>
                </span>
              )}
            </React.Fragment>
          );
        })}
        {/* What is on each cut: a small mark on it. */}
        {cutFx.filter((fx) => onScreen(fx.at - 0.5, fx.at + 0.5)).map((fx) => (
          <span key={`fx${fx.id}`} data-cut-fx={fx.kind} title={`${cutFxName(fx)} on this cut: right-click the cut to change it`} className={`absolute top-1/2 z-[8] w-4 h-4 -ml-2 -mt-2 rounded-[3px] grid place-items-center border border-white/80 text-white pointer-events-none ${fx.kind === 'smooth' ? 'bg-teal-600' : 'bg-slate-900'}`} style={{ left: `${pct(fx.at)}%` }}>
            <Blend className="w-2.5 h-2.5" />
          </span>
        ))}
        {onArrangeV1 && duration > 0 && !blade && !v1Off && (
          <V1Edges
            clock={laneClock}
            pieces={pieces}
            source={duration}
            marks={() => v1EdgeMarks.current()}
            view={trimView}
            onPick={(piece) => {
              groupApi.current.marquee([], false);
              setV1Pick({ start: piece.start, end: piece.end });
              setFocus('main');
            }}
            onEdit={(asked, result) => v1Edge.current(asked, result)}
            onJoin={(cut) => v1Ops.current.join(cut)}
            onCutMenu={(at, x, y) => setCutMenu({ at, x, y })}
          />
        )}
        {onMainTransformChange && duration > 0 && !blade && !v1Off && (
          <V1Fades
            clock={laneClock}
            pieces={pieces}
            fades={v1.fades}
            trim={trimmed ? trimNow : null}
            picked={v1PickNow}
            marks={() => v1EdgeMarks.current()}
            onPick={(piece) => {
              groupApi.current.marquee([], false);
              setV1Pick({ start: piece.start, end: piece.end });
              setFocus('main');
            }}
            onSet={(piece, side, seconds) => v1FadeSet.current(piece, side, seconds)}
          />
        )}
        {duration > 0 && onScreen(v1End, v1End + 1) && (          <span className="absolute top-0 bottom-0 right-0 bg-slate-950/80 pointer-events-none" style={{ left: `${pct(v1End)}%` }} title="The video ends here" />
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
    const captionLane = ({ pct, windowSeconds, onScreen, timeAt, dubHueAt, far: laneFar }: LaneClock) => {
      // From afar the captions are joined as the dub's lines under them are (Mock B, 2026-12-27), and one is only picked.
      const joined = laneFar?.view.far ? laneFar : null;
      const gripOf = (n: number, x: number, width: number) => captionGripAt(x, width, { before: captionsMeet(captionsRef.current, n - 1), after: captionsMeet(captionsRef.current, n) });
      const press = (index: number) => (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        if (blade) {
          captionOps.current.split(index, bladeT.current ?? timeAt(e.clientX));
          return;
        }
        // Ctrl + click adds a caption to what is picked, or takes it out, as for clips and texts.
        if (e.ctrlKey || e.metaKey) {
          groupApi.current.toggle(`s:${index}`);
          return;
        }
        const box = e.currentTarget.getBoundingClientRect();
        const grip = joined ? 'move' : gripOf(index, e.clientX - box.left, box.width);
        if (grip === 'move' && !e.altKey && !e.shiftKey && groupApi.current.grab(`s:${index}`, e, { timeAt, windowSeconds })) return;
        captionDragRef.current.begin(index, grip, e, { timeAt }, Boolean(joined));
      };
      const names = captionPresets(captionStyle, cues);
      // While the picked things are dragged together, the picked captions go with them.
      const shown = groupShift && groupIds.captions.size > 0 ? cues.map((c, n) => (groupIds.captions.has(String(n)) ? { ...c, start: c.start + groupShift, end: c.end + groupShift } : c)) : cues;
      const held = holdCaptionGaps(shown, holdWith);
      const farCues = joined
        ? shown.map((cue, n) => ({ from: cue.start, to: cue.end, line: -1 - n, hue: undefined, ...joined.under(cue.start, cue.end), off: Boolean(cue.off) }))
        : [];
      return (
        <div
          // A layer of its own: with an hour of captions on screen, the hatching was drawn again on every frame the playhead moved.
          className="absolute inset-0 will-change-transform touch-none"
          onPointerMove={(e) => captionDragRef.current.move(e, { timeAt })}
          onPointerUp={(e) => captionDragRef.current.end(true, e.timeStamp)}
          onPointerCancel={() => captionDragRef.current.end(false)}
          onLostPointerCapture={() => captionDragRef.current.end(false)}
          onContextMenu={(e) => {
            e.preventDefault();
            openLaneMenu.current({ x: e.clientX, y: e.clientY, t: timeAt(e.clientX), kind: 'captions' });
          }}
        >
          {/* Held on screen until the next caption, with no voice under it: drawn hatched, behind the captions. */}
          {!joined && held.map((h, n) =>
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
          {joined &&
            passageRuns(farCues, (c) => joined.view.passageOf(c.line), joined.view.gap, (c) => `${c.off}`).map(({ from, to, items: [{ hue, off }] }) =>
              onScreen(from, to) ? (
                <span
                  key={from}
                  aria-hidden="true"
                  data-caption-passage=""
                  className={`absolute top-1 bottom-1 rounded-[3px] border border-black/40 pointer-events-none ${off ? 'opacity-40' : ''}`}
                  style={{
                    left: `${pct(from)}%`,
                    width: `max(1px, calc(${((to - from) / windowSeconds) * 100}% - 1px))`,
                    background: hue ? mixHex(joined.tone.body, clipColoursOf(hue).body, joined.view.near) : '#3a3c42',
                  }}
                />
              ) : null
            )}
          {shown.map((cue, n) => {
            if (!onScreen(cue.start, cue.end)) return null;
            // Link off: a caption moved off its voice (or left behind by it) says by how much; a click on that puts it back.
            const off = captionVoiceOffset?.(cue) ?? null;
            // The colour of its dub line, as the clip under it is drawn (Clip colours: By line).
            const hue = joined ? undefined : dubHueAt?.(cue.start, cue.end);
            const lit = n === active || n === picked || groupIds.captions.has(String(n));
            const light = litSide(captionEdge, 'caption', String(n));
            return (
              <div
                key={n}
                role="button"
                data-blade=""
                tabIndex={-1}
                onPointerDown={press(n)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openLaneMenu.current({ x: e.clientX, y: e.clientY, t: timeAt(e.clientX), kind: 'caption', index: n });
                }}
                onPointerMove={(e) => {
                  // The cursor says what a press there would do; the lane's own while one is held, the Blade's with the Blade.
                  if (joined || blade || drag.current) return;
                  const box = e.currentTarget.getBoundingClientRect();
                  e.currentTarget.style.cursor = CAPTION_CURSOR[gripOf(n, e.clientX - box.left, box.width)];
                }}
                onPointerLeave={(e) => {
                  e.currentTarget.style.cursor = '';
                }}
                title={`${formatCaptionTime(cue.start)} – ${formatCaptionTime(cue.end)}\n${cue.text}\n\n${cue.off ? 'Turned off: not on the picture nor in the MP4 (right-click to turn it on)\n' : ''}${
                  off !== null
                    ? `${Math.abs(off).toFixed(2)} s ${off > 0 ? 'after' : 'before'} its voice`
                    : cue.placed
                      ? 'Placed by hand'
                      : 'On the voice: starts on its first word, ends on its last'
                }\n\n${captionsLinked ? 'Drag to move it with its voice' : 'Drag to move it on its own (Link is off)'}, Alt + drag for a copy · drag an edge to trim it, the middle of a cut to move the cut · double-click to go there`}
                data-caption-box=""
                className={joined ? `absolute top-1 bottom-1 rounded-[1px] cursor-default touch-none select-none ${lit ? 'min-w-[3px] bg-white/45 z-10' : off !== null ? 'min-w-[2px] bg-amber-400/60' : 'hover:bg-white/30'}` : `@container group absolute top-1 bottom-1 min-w-[3px] rounded-[3px] border px-1.5 text-[10.5px] ${moving ? 'leading-[15px] pt-0.5' : 'leading-[20px]'} truncate cursor-default touch-none select-none ${
                  hue
                    ? `text-white hover:brightness-125 ${lit ? '!border-slate-200' : ''}`
                    : lit
                      ? 'bg-[#55585f] border-slate-200 text-white'
                      : 'bg-[#3a3c42] border-[#4b4e56] text-slate-200 hover:bg-[#45474e]'
                } ${off !== null ? '!border-amber-400' : ''} ${cue.off ? 'line-through opacity-40' : ''}`}
                style={{
                  left: `${pct(cue.start)}%`,
                  width: `${((cue.end - cue.start) / windowSeconds) * 100}%`,
                  ...(hue && { background: clipColoursOf(hue)[lit ? 'lit' : 'body'], borderColor: clipColoursOf(hue).band }),
                }}
              >
                {!joined && <>
                <span aria-hidden="true" className="absolute left-0 top-0 bottom-0 w-1.5 group-hover:bg-white/25" />
                {/* Mock C: grey boxes as DaVinci's subtitles; the words only where a box has room for them (the tip always has them) */}
                <span className="@max-[72px]:invisible">{cue.text.replace(/\n/g, ' ')}</span>
                {moving && <span className="block truncate text-[9.5px] leading-[12px] text-violet-200/90">{names.get(cue) === OWN_MOTION ? 'Own animation' : (presetById(names.get(cue) ?? '')?.name ?? '')}</span>}
                <span aria-hidden="true" className="absolute right-0 top-0 bottom-0 w-1.5 group-hover:bg-white/25" />
                {light && <EdgeLight side={light} />}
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
                </>}
              </div>
            );
          })}
          {captionTold && (
            <>
              {captionTold.reach && <TrimReach className="top-1 bottom-1" style={{ left: `${pct(captionTold.reach.from)}%`, width: `${pct(captionTold.reach.to) - pct(captionTold.reach.from)}%` }} />}
              {captionTold.at !== null && <span aria-hidden="true" className={`absolute inset-y-0 z-20 w-px pointer-events-none ${captionTold.told.stuck ? 'bg-rose-500' : 'bg-cyan-300'}`} style={{ left: `${pct(captionTold.at)}%` }} />}
              <TrimTip {...captionTold.told} />
            </>
          )}
        </div>
      );
    };
    /**
     * T1 (in front of everything) or T2 (behind the person): drag a text down or up past its lane to move it to the other.
     * SC: the Screen page's replacements of words on the video, moved only in time.
     */
    const textLane = (which: 'front' | 'behind' | 'screen' | 'sub2', copyLane?: string, kineticRow?: number) => ({ pct, windowSeconds, onScreen, timeAt }: LaneClock) => {
      const behindLane = which === 'behind';
      // A copied text's lane (one per language) and a kinetic row move only in time, as Screen text does.
      const screenLane = which === 'screen' || which === 'sub2' || Boolean(copyLane) || kineticRow !== undefined;
      const onThisLane = (item: TextItem | undefined) =>
        Boolean(item) &&
        (kineticRow !== undefined
          ? item!.kinetic?.row === kineticRow
          : copyLane
            ? Boolean(item!.copy) && copyLaneOf(item!.copy!) === copyLane
            : which === 'sub2'
              ? Boolean(item!.sub2)
              : which === 'screen'
                ? Boolean(item!.screen)
                : !item!.screen && !item!.sub2 && !item!.copy && !item!.kinetic && item!.behind === behindLane);
      const gripOf = (item: TextItem, x: number, width: number) => captionGripAt(x, width, { before: Boolean(textMeeting(textsRef.current, item, 'start')), after: Boolean(textMeeting(textsRef.current, item, 'end')) });
      return (
      <div
        className="absolute inset-0 touch-none"
        onPointerMove={(e) => textDragRef.current.move(e, { timeAt })}
        onPointerUp={(e) => textDragRef.current.end(true, e.timeStamp)}
        onPointerCancel={() => textDragRef.current.end(false)}
        onLostPointerCapture={() => textDragRef.current.end(false)}
        onContextMenu={(e) => {
          e.preventDefault();
          openLaneMenu.current({ x: e.clientX, y: e.clientY, t: timeAt(e.clientX), kind: 'texts', lane: which, ...(copyLane ? { copy: copyLane } : {}) });
        }}
      >
        {textsNow.map((item) => {
          if (!onThisLane(item) || !onScreen(item.start, item.end)) return null;
          const lift = textLift?.id === item.id ? textLift : null;
          const light = litSide(textEdge, 'text', item.id);
          return (
            <div
              key={item.id}
              role="button"
              data-blade={textCuts(item) ? '' : undefined}
              data-text-box=""
              tabIndex={-1}
              title={`${formatCaptionTime(item.start)} – ${formatCaptionTime(item.end)}\n${item.text}\n\nDrag to move it${item.copy || item.kinetic ? '' : ', Alt + drag for a copy'} · drag an edge to trim it, the middle of a cut to move the cut · click to edit it${item.comp ? ' · double-click to open it in Motion' : ''}\n${
                copyLane ? `Copies ${item.copy?.graphic ? '' : 'the animation of '}"${item.copy?.from.replace(/\n/g, ' / ')}"${item.copy?.ref ? ` (${item.copy.ref})` : ''}${item.copy?.auto ? ' · Automatic words' : ''}` : screenLane ? 'Replaces words on the video (Screen page)' : behindLane ? 'Drag it up to T1 to bring it in front of the person' : 'Drag it down to T2 to put it behind the person'
              }`}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                openLaneMenu.current({ x: e.clientX, y: e.clientY, t: timeAt(e.clientX), kind: 'text', id: item.id });
              }}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                if (blade) {
                  // The Blade cuts a text too: one half keeps its way in, the other its way out.
                  splitTextAt.current(item.id, bladeT.current ?? timeAt(e.clientX));
                  return;
                }
                if (e.ctrlKey || e.metaKey) {
                  groupApi.current.toggle(`t:${item.id}`);
                  return;
                }
                const box = e.currentTarget.getBoundingClientRect();
                const grip = gripOf(item, e.clientX - box.left, box.width);
                if (grip === 'move' && !e.altKey && !e.shiftKey && groupApi.current.grab(`t:${item.id}`, e, { timeAt, windowSeconds })) return;
                // As the project has it: the one drawn may be a draft's.
                const saved = textsRef.current.find((t) => t.id === item.id);
                if (saved) textDragRef.current.begin(saved, grip, e, { timeAt });
              }}
              onPointerMove={(e) => {
                // The cursor says what a press there would do; the lane's own while one is held, the Blade's with the Blade.
                if (blade || textDrag.current) return;
                const box = e.currentTarget.getBoundingClientRect();
                e.currentTarget.style.cursor = CAPTION_CURSOR[gripOf(item, e.clientX - box.left, box.width)];
              }}
              onPointerLeave={(e) => {
                e.currentTarget.style.cursor = '';
              }}
              className={`group absolute top-1 bottom-1 min-w-[3px] rounded-[4px] border px-1.5 text-[10.5px] leading-[18px] truncate cursor-default touch-none select-none ${behindLane ? 'border-dashed' : ''} ${
                lift && lift.behind !== item.behind
                  ? 'bg-fuchsia-500/10 border-dashed border-fuchsia-300/50 text-fuchsia-100/50'
                  : item.id === selectedTextId || groupIds.texts.has(item.id)
                    ? screenLane
                      ? 'bg-teal-400/35 border-teal-200 text-white'
                      : 'bg-fuchsia-400/35 border-fuchsia-200 text-white'
                    : screenLane
                      ? 'bg-teal-500/15 border-teal-400/40 text-teal-100 hover:bg-teal-500/25'
                      : 'bg-fuchsia-500/15 border-fuchsia-400/40 text-fuchsia-100 hover:bg-fuchsia-500/25'
              }`}
              style={{ left: `${pct(item.start)}%`, width: `${((item.end - item.start) / windowSeconds) * 100}%` }}
            >
              <span aria-hidden="true" className="absolute left-0 top-0 bottom-0 w-1.5 group-hover:bg-fuchsia-200/40" />
              {item.title !== 'none' && <span className="mr-1 opacity-70">{TEXT_TITLES.find((d) => d.id === item.title)?.label} ·</span>}
              {item.icon && <IconMark icon={item.icon} className="inline-block w-3 h-3 mr-1 align-[-2px]" />}
              {item.text.replace(/\n/g, ' ') || 'Empty'}
              <span aria-hidden="true" className="absolute right-0 top-0 bottom-0 w-1.5 group-hover:bg-fuchsia-200/40" />
              {light && <EdgeLight side={light} />}
              {textTold?.id === item.id && <TrimTip {...textTold.told} />}
            </div>
          );
        })}
        {textTold && onThisLane(textsNow.find((t) => t.id === textTold.id)) && (
          <>
            {textTold.reach && <TrimReach className="top-1 bottom-1" style={{ left: `${pct(textTold.reach.from)}%`, width: `${pct(textTold.reach.to) - pct(textTold.reach.from)}%` }} />}
            {textTold.at !== null && <span aria-hidden="true" className={`absolute inset-y-0 z-20 w-px pointer-events-none ${textTold.told.stuck ? 'bg-rose-500' : 'bg-cyan-300'}`} style={{ left: `${pct(textTold.at)}%` }} />}
          </>
        )}
        {/* Taken up or down: drawn where it lands when let go, as Resolve draws a clip on the track under the pointer */}
        {(which === 'front' || which === 'behind') && !copyLane && kineticRow === undefined && textLift && textLift.behind === behindLane && textsNow.filter((t) => t.id === textLift.id && t.behind !== behindLane).map((t) => (
          <div
            key="lift"
            data-text-lift=""
            className={`absolute top-1 bottom-1 z-20 min-w-[3px] rounded-[4px] border px-1.5 text-[10.5px] leading-[18px] text-white truncate pointer-events-none bg-violet-500/60 border-violet-200 ${behindLane ? 'border-dashed' : ''}`}
            style={{ left: `${pct(t.start)}%`, width: `${((t.end - t.start) / windowSeconds) * 100}%` }}
          >
            {t.text.replace(/\n/g, ' ') || 'Empty'}
          </div>
        ))}
        {/* Say it: the draft, over the text it changes or on its own; it takes no clicks, as it is not in the project yet */}
        {which === 'front' && !copyLane && kineticRow === undefined && sayDraft && onScreen(sayDraft.start, sayDraft.end) && (
          <div
            data-say-draft=""
            className="absolute top-1 bottom-1 z-10 min-w-[3px] rounded-[4px] border border-dashed border-indigo-300 bg-indigo-500/45 px-1.5 text-[10.5px] leading-[18px] text-white truncate pointer-events-none"
            style={{ left: `${pct(sayDraft.start)}%`, width: `${((sayDraft.end - sayDraft.start) / windowSeconds) * 100}%` }}
          >
            Draft · {sayDraft.text.replace(/\n/g, ' ')}
          </div>
        )}
        {/* Chat's words, not kept yet: a click picks one, and the Inspector shows it */}
        {which === 'front' && !copyLane && kineticRow === undefined && chatTexts.map((t) => onScreen(t.start, t.end) && (
          <button
            key={t.id}
            type="button"
            data-chat-draft={t.id}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => pickChatDraft.current(t.id)}
            title="A draft of the Chat, not in the project yet"
            className={`absolute top-1 bottom-1 z-10 min-w-[3px] rounded-[4px] border border-dashed px-1.5 text-left text-[10.5px] leading-[18px] text-white truncate cursor-default ${t.id === chatPicked ? 'border-white bg-indigo-500/70' : 'border-indigo-300 bg-indigo-500/45'}`}
            style={{ left: `${pct(t.start)}%`, width: `${((t.end - t.start) / windowSeconds) * 100}%` }}
          >
            Draft · {t.text.replace(/\n/g, ' ')}
          </button>
        ))}
      </div>
      );
    };
    return [
      {
        key: 'video',
        label: 'V1',
        kind: 'video' as const,
        // A story's own timeline has its film on V2: the project's video, off there, only takes room (Tracks shown brings it back).
        visibility: { label: 'Video strip', shownByDefault: !(storyOpen && v1Off) },
        height: VIDEO_LANE_HEIGHT,
        mediaEnd: length,
        // Folded, and in the navigator: the video's own span.
        bars: [{ start: 0, end: length }],
        color: '#8b5cf6',
        // Right-click: add a track above V1 (the menu only sets state, so an older copy of it is as good).
        onHeadMenu: (e, sight) => insertLane.openTrackMenu(e, 1, sight),

        head: (
          <>
            {insertLane.v1Badge}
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
        render: (lane: LaneClock) => (
          <div
            className={`fade-host absolute inset-0 ${v1Off ? 'opacity-35' : ''}`}
            onContextMenu={(e) => {
              // V1 not cut yet is one piece: its menu too (a cut one's pieces and gaps open their own).
              if (e.defaultPrevented || inPieces || !pieces.length) return;
              e.preventDefault();
              openLaneMenu.current({ x: e.clientX, y: e.clientY, t: lane.timeAt(e.clientX), kind: 'v1', piece: pieces[0] });
            }}
          >
            {videoLane(lane)}
          </div>
        ),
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
                  <span className="font-mono text-[10.5px] font-semibold text-amber-200">FX</span>
                  <span className="truncate" title="Adjustment clips and looks: they change the video and every clip under them">Adjustment</span>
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
                  onCut={
                    blade
                      ? (id, t) => {
                          const look = looks.find((l) => l.id === id);
                          const halves = look && splitLook(look, bladeT.current ?? t, crypto.randomUUID());
                          if (halves) changeLooks(looks.flatMap((l) => (l.id === id ? halves : [l])));
                          else setEditNote('Too close to the edge to cut there.');
                        }
                      : undefined
                  }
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
              onHeadMenu: (e: React.MouseEvent, sight?: SightEntry[]) => {
                e.preventDefault();
                openLaneMenu.current({ x: e.clientX, y: e.clientY, t: playheadRef.current, head: true, sight, kind: 'texts', lane: 'screen' });
              },
            },
          ]
        : []),
      // T3, T4…: texts that copy a reference's animation, one lane per language (Copy animation on the Screen page).
      // A whole graphic's clip opens into its layers, each with its own times.
      ...copyLanes(textsNow).flatMap(({ lane, label, part: partName }) => {
        const here = textsNow.filter((t) => t.copy && copyLaneOf(t.copy) === lane);
        const lang = lane.split('#')[0];
        // The clip whose layers show: the picked one, the one at the playhead, else the first.
        const clip = here.find((t) => t.id === selectedTextId && t.copy?.graphic) ?? here.find((t) => t.copy?.graphic) ?? null;
        const own = clip && !clip.copy?.part && !clip.copy?.own ? (copyG.graphic?.id === clip.copy!.graphic ? copyG.graphic : allGraphics.find((g) => g.id === clip.copy!.graphic)) : undefined;
        const open = Boolean(own) && (openCopies[lane] ?? (copyPage && lang === copyG.lang));
        const edit = (id: string, patch: { shift?: number; hidden?: boolean }) => {
          if (copyLive.current.graphic?.id === own!.id) copyLive.current.editPart(id, patch);
        };
        return [
          {
            key: `copy:${lane}`,
            label,
            kind: 'text' as const,
            height: TEXT_LANE_HEIGHT,
            group: TEXT_GROUP,
            bars: here.map((t) => ({ start: t.start, end: t.end, id: t.id })),
            pick: 't',
            color: '#818cf8',
            onPickBar: pickTextBar,
            head: (
              <>
                <span className="font-mono text-[10.5px] font-semibold text-indigo-300">{label}</span>
                {own && (
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-label={open ? 'Close its layers' : 'Open its layers'}
                    title={open ? 'Close its layers' : 'Open its layers: when each comes and goes'}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenCopies((was) => ({ ...was, [lane]: !open }));
                    }}
                    className="shrink-0 w-5 h-5 -mx-0.5 rounded grid place-items-center text-slate-300 hover:bg-white/10 cursor-default"
                  >
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? '' : '-rotate-90'}`} />
                  </button>
                )}
                <span className="truncate" title={`${languageName(lang)}: copied from a reference (AI tools · Copy animation)`}>
                  {partName ? `${partName} · ${languageName(lang)}` : languageName(lang)}
                </span>
              </>
            ),
            render: textLane('front', lane),
            onHeadMenu: (e: React.MouseEvent, sight?: SightEntry[]) => {
              e.preventDefault();
              openLaneMenu.current({ x: e.clientX, y: e.clientY, t: playheadRef.current, head: true, sight, kind: 'texts', lane: 'front', copy: lane });
            },
          },
          ...(open
            ? own!.parts.map((p) => ({
                key: `copypart:${lane}:${p.id}`,
                label: p.name,
                kind: 'text' as const,
                height: 22,
                head: (
                  <>
                    <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => { showGraphicNow.current(own!.id); copyLive.current.pick(p.id); }} className={`pl-7 min-w-0 truncate text-left text-[10.5px] cursor-default ${copyPage && copyG.part?.id === p.id ? 'text-white' : 'text-slate-400 hover:text-slate-200'}`}>
                      {p.name}
                    </button>
                    <LayerEye part={p} onChange={(hidden) => { showGraphicNow.current(own!.id); edit(p.id, { hidden }); }} />
                  </>
                ),
                render: ({ pct, windowSeconds, onScreen }: LaneClock) => (
                  <div className="absolute inset-0">
                    {here.filter((t) => t.copy?.graphic === own!.id && onScreen(t.start, t.end)).map((t) => (
                      <CopyLayerBar key={t.id} item={t} graphic={own!} part={p} picked={copyPage && copyG.part?.id === p.id} pct={pct} windowSeconds={windowSeconds} onPick={() => { showGraphicNow.current(own!.id); copyLive.current.pick(p.id); }} onShift={(shift) => edit(p.id, { shift })} />
                    ))}
                  </div>
                ),
              }))
            : []),
        ];
      }),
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
        visibility: { label: 'Text overlays', shownByDefault: Boolean(sayDraft) || chatTexts.length > 0 || textsNow.some((t) => !t.screen && !t.sub2 && !t.copy) },
        height: TEXT_LANE_HEIGHT,
        group: TEXT_GROUP,
        bars: textsNow.filter((t) => !t.behind && !t.screen && !t.sub2 && !t.copy && !t.kinetic).map((t) => ({ start: t.start, end: t.end, id: t.id })),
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
        onHeadMenu: (e: React.MouseEvent, sight?: SightEntry[]) => {
          e.preventDefault();
          openLaneMenu.current({ x: e.clientX, y: e.clientY, t: playheadRef.current, head: true, sight, kind: 'texts', lane: 'front' });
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
              bars: textsNow.filter((t) => t.behind && !t.screen && !t.sub2 && !t.copy && !t.kinetic).map((t) => ({ start: t.start, end: t.end, id: t.id })),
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
              onHeadMenu: (e: React.MouseEvent, sight?: SightEntry[]) => {
                e.preventDefault();
                openLaneMenu.current({ x: e.clientX, y: e.clientY, t: playheadRef.current, head: true, sight, kind: 'texts', lane: 'behind' });
              },
            },
          ]
        : []),
      {
        key: 'captions',
        label: 'Captions',
        kind: 'captions' as const,
        visibility: { label: 'Captions', shownByDefault: !(storyOpen && captionsOff) },
        height: moving ? CAPTION_LANE_HEIGHT + 10 : CAPTION_LANE_HEIGHT,
        bars: cues.map((c, n) => ({ start: c.start, end: c.end, id: String(n) })),
        pick: 's',
        color: '#38bdf8',
        head: (
          <>
            {/* A click on the track's name picks every caption, so an effect or a style goes on the whole SRT (user, 2026-12-23) */}
            <button
              type="button"
              aria-label="Pick every caption"
              title="Click: pick every caption, then an effect or a style goes on all of them"
              onClick={() => groupApi.current.pickMany(captionsRef.current.map((_, n) => `s:${n}`))}
              className="font-mono text-[10.5px] font-semibold text-sky-300 cursor-default hover:text-white"
            >
              ST1
            </button>
            {/* A child of the head itself, as every track's name: it drops under the buttons' line, as DaVinci's (2026-12-24) */}
            <span
              className={`truncate cursor-default hover:text-white ${captionsOff ? 'text-slate-500' : ''}`}
              onClick={() => groupApi.current.pickMany(captionsRef.current.map((_, n) => `s:${n}`))}
            >
              Captions
            </span>
            <button
              type="button"
              data-on={captionsOff || undefined}
              role="switch"
              aria-checked={!captionsOff}
              aria-label="SRT: subtitles in the preview and the MP4"
              title={captionsOff ? 'Captions are off: not in the preview and not in the MP4, as a DaVinci subtitle track turned off. Click to turn them on' : 'Turn the captions off: the MP4 is made without them, as a DaVinci subtitle track turned off'}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                toggleCaptionsTrack();
              }}
              className="shrink-0 h-6 px-1.5 rounded-md flex items-center gap-1.5 hover:bg-white/10 cursor-default"
            >
              {/* Named, with a switch: on or off reads at a glance (user, 2026-12-22) */}
              <span className={`text-[10.5px] font-semibold ${captionsOff ? 'text-slate-500' : 'text-slate-100'}`}>SRT</span>
              <span aria-hidden="true" className={`relative w-[24px] h-[13px] rounded-full border border-black/60 ${captionsOff ? 'bg-slate-700' : 'bg-indigo-500'}`}>
                <span className={`absolute top-[1px] w-[9px] h-[9px] rounded-full bg-white transition-all ${captionsOff ? 'left-[1px] opacity-70' : 'left-[12px]'}`} />
              </span>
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
              <ArrowRightToLine className="w-[18px] h-[18px]" />
              {holdMode === 'bridge' && <span className="text-[9px] font-semibold leading-none">{bridgeSeconds}s</span>}
            </button>
          </>
        ),
        render: (lane: LaneClock) => <div className={`absolute inset-0 ${captionsOff ? 'opacity-35' : ''}`}>{captionLane(lane)}</div>,
        onHeadMenu: (e: React.MouseEvent, sight?: SightEntry[]) => {
          e.preventDefault();
          openLaneMenu.current({ x: e.clientX, y: e.clientY, t: playheadRef.current, head: true, sight, kind: 'captions' });
        },
      },
      // ST2: a second subtitle track, only while there is one (right-click ST1 makes it).
      ...(textsNow.some((t) => t.sub2)
        ? [
            {
              key: 'sub2',
              label: 'ST2',
              kind: 'text' as const,
              height: TEXT_LANE_HEIGHT,
              bars: textsNow.filter((t) => t.sub2).map((t) => ({ start: t.start, end: t.end, id: t.id })),
              pick: 't',
              color: '#d9b441',
              onPickBar: pickTextBar,
              head: (
                <>
                  <span className="font-mono text-[10.5px] font-semibold text-amber-200">ST2</span>
                  <span className="truncate" title="Second subtitles, under the captions: right-click for where they come from">
                    Second subtitles
                  </span>
                </>
              ),
              render: textLane('sub2'),
              onHeadMenu: (e: React.MouseEvent, sight?: SightEntry[]) => {
                e.preventDefault();
                openLaneMenu.current({ x: e.clientX, y: e.clientY, t: playheadRef.current, head: true, sight, kind: 'texts', lane: 'sub2' });
              },
            },
          ]
        : []),
    ];
    // The lanes read the texts' drag handlers through refs; these say when they are drawn again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pieces, gaps, ownOnV1, insertLane.dest, inPieces, v1CutTimes, cutFx, looks, v1, renders.now, gapPickNow, thumbs, duration, videoSize, laneView, cues, active, picked, video.name, total, length, trimNow.start, trimNow.end, trimmed, v1CutKey, v1Pick, focus, textsNow, selectedTextId, frame, textLift, anyBehind, anyScreen, personOn, personSpans, personChecks, looks, selectedLookId, v1, v1Keys, captionStyle, blade, groupIds, groupShift, holdWith, v1Off, captionsOff, toggleCaptionsTrack, allGraphics, copyG.graphic, copyG.part?.id, copyG.lang, copyPage, openCopies, sayDraft, storyOpen, chatTexts, chatPicked, captionEdge, captionTold, captionsLinked, textEdge, textTold]);

  // On the page's own layer, above the app's header, whatever the Dub step sits in.
  // The caption picked; else the one being said; else the next one after the playhead (or the last).
  const upcoming = cues.findIndex((c) => c.start >= clock.currentTime);
  const selected = picked >= 0 && picked < cues.length ? picked : active >= 0 ? active : upcoming >= 0 ? upcoming : cues.length - 1;
  // The list's own measure (letters as read, Indian scripts by akshara), so the count and the amber rows agree.
  const fast = useMemo(() => cues.filter((c) => subtitleStats(c, { maxChars: Infinity, maxLines: Infinity, maxCps }).overCps).length, [cues, maxCps]);
  // The still nearest the playhead, under the Frame's small picture and the zoom navigator.
  const stillNow = thumbs.length ? thumbs.reduce((a, b) => (Math.abs(b.t - (v1SourceAt(runs, clock.currentTime) ?? 0)) < Math.abs(a.t - (v1SourceAt(runs, clock.currentTime) ?? 0)) ? b : a)).src : null;
  const framed = frame.ratio !== 'source' && videoSize ? cropSize(videoSize, frame.ratio) : null;
  const shape = framed ? frame.ratio : videoSize ? ratioLabel(videoSize.width, videoSize.height) : aspect ? ratioLabel(aspect, 1) : '16:9';
  // What the inspector shows: the thing picked last while it is still there, else the project.
  const pickedText = textsNow.find((t) => t.id === selectedTextId) ?? null;
  const pickedLook = looks.find((l) => l.id === selectedLookId) ?? null;
  /** The node of the picked look that the wheels, the curves and the Inspector work on. */
  const [nodePick, setNodePick] = useState<{ look: string; node: string } | null>(null);
  const graphed = (l: VideoLook) => hasGraph(l) || Boolean(l.nodes?.length);
  const nodeIn = (l: VideoLook) => {
    const own = graphOf(l).nodes.filter((n) => n.kind === 'node');
    return own.find((n) => nodePick?.look === l.id && n.id === nodePick.node) ?? own[0];
  };
  /** That node as a look by itself; a look that is no graph is itself. */
  const workOf = (l: VideoLook) => (graphed(l) ? lookOfNode(l, nodeIn(l)) : l);
  /** Changes what the tools work on: the look, or the node of it that was picked when it was asked for. */
  const changeWork = (id: string, change: (l: VideoLook) => VideoLook, node?: string) =>
    changeLooks(looksRef.current.looks.map((l) => {
      if (l.id !== id) return l;
      if (!graphed(l)) return change(l);
      const at = graphOf(l).nodes.find((n) => n.id === node) ?? nodeIn(l);
      return withNodeLook(l, at.id, change(lookOfNode(l, at)));
    }));
  /** Snapshot: the picture at the playhead through the Frame, with its look, saved as a PNG. */
  const takeSnapshot = async () => {
    const t = clock.getLiveTime?.() ?? clock.currentTime;
    // With the light copy playing, the still comes from the original, at its full size.
    const el = lightUrl ? await openHiddenVideo(video.url).then(async (v) => (await seekVideo(v, v1SourceAt(runs, t) ?? t), v)).catch(() => null) : stageRef.current?.querySelector<HTMLVideoElement>('video:not([data-standby])');
    setSnapNote(null);
    try {
      if (!el) throw new Error('The video is not showing yet.');
      const size = el.videoWidth && el.videoHeight ? { width: el.videoWidth, height: el.videoHeight } : null;
      const win = size && frame.ratio !== 'source' ? cropSize(size, frame.ratio) : null;
      const crop = size && win ? { ...cropOrigin(size, win, centreAt(frame, t)), ...win } : null;
      const look = lookAt(looks.filter((l) => !l.only), t);
      const blob = await snapshotPng(el, crop, look && look.strength > 0 ? lookMath(look) : null, transformAt(v1, v1Keys, t), allPassesAt(looks, t));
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
      const halves = splitCaptionAt(cue, at, captionLimitsNow, captionWords);
      if (!halves) {
        setEditNote('Too close to the edge of the caption to cut there.');
        return true;
      }
      saveCaptions([...captions.slice(0, index), ...halves, ...captions.slice(index + 1)]);
      pickCaption(index + 1, halves[1]);
      return true;
    },
    join: (index) => {
      if (!captions[index]) return false;
      if (!captions[index + 1]) {
        setEditNote('The last caption has no next one to join.');
        return true;
      }
      const joined = joinCaptions(captions[index], captions[index + 1], captionLimitsNow);
      saveCaptions([...captions.slice(0, index), joined, ...captions.slice(index + 2)]);
      pickCaption(index, joined);
      return true;
    },
  };
  // What the picked thing is: the keys act on it, as Resolve's do on the clip picked.
  const dubPicked = focus === 'audio' && dubLine !== null;
  const captionPicked = focus === 'caption' && picked >= 0 && picked < captions.length;
  const textPicked = focus === 'text' && selectedTextId && texts.some((t) => t.id === selectedTextId) ? selectedTextId : null;
  editKeys.current = {
    swap: (way) => {
      if (focus === 'main' && v1PickNow && swapV1(way)) return;
      if (focus === 'clip' && insertLane.swapPicked(way)) return;
      setEditNote('Pick a clip, or a piece of V1, to swap it with its neighbour.');
    },
    blade,
    setBlade,
    loop: () => {
      setLoopOn(!loopOn);
      setEditNote(loopOn ? 'Loop is off.' : `Loop is on: ${formatTimecode(loop.start)} – ${formatTimecode(loop.end)}, ${loop.of === 'range' ? 'In to Out' : loop.of === 'picked' ? 'what is picked' : 'the whole timeline'}. I and O set In and Out.`);
    },
    trimHere: (edge) => {
      const at = clock.getLiveTime?.() ?? clock.currentTime;
      const text = focus === 'text' ? textsRef.current.find((x) => x.id === selectedTextId) : undefined;
      if (text) {
        if (at < text.start + MIN_TEXT || at > text.end - MIN_TEXT) return setEditNote('Put the playhead inside the picked text.');
        return onTextsChange([...trimText(textsRef.current, text.id, edge, at).texts].sort((a, b) => a.start - b.start));
      }
      const cue = focus === 'caption' ? captionsRef.current[picked] : undefined;
      if (cue) {
        if (at < cue.start + 0.1 || at > cue.end - 0.1) return setEditNote('Put the playhead inside the picked caption.');
        return saveCaptions(trimCaption(captionsRef.current, picked, edge, at, total).cues);
      }
      // A V1 piece picked: that. Else the clip under the playhead, and V1 where there is none.
      if (focus === 'main' && v1Ops.current.trim(edge)) return;
      if (insertLane.trimToPlayhead(edge) || v1Ops.current.trim(edge)) return;
      setEditNote('Nothing to trim at the playhead.');
    },
    switchPicked: () => {
      if (focus === 'caption') {
        const which = multiRef.current.length > 1 ? membersOf(multiRef.current).captions : [picked];
        if (!captionsRef.current[which[0]]) return false;
        turnCaptions(which, !captionsRef.current[which[0]].off);
        return true;
      }
      const ids = groupIds.clips.size > 0 ? groupIds.clips : insertLane.picked ? new Set([insertLane.picked.id]) : new Set<string>();
      return insertLane.switchClips(ids);
    },
    split: () => {
      if (dubPicked) dubActions.current?.split();
      else if (focus === 'clip' && insertLane.picked) insertLane.splitPicked();
      else if (textPicked) splitTextAt.current(textPicked, clock.getLiveTime?.() ?? clock.currentTime);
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
      else if (textPicked) joinTextAt(textPicked);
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
    remove: (ripple: boolean) => {
      if (!dubPicked) return false;
      dubActions.current?.remove(ripple);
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
    if (focus === 'audio' && keepsGroup.current()) return;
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
    // The second subtitles stop at each other too: they show one at a time.
    const seconds = secondRoom(textsRef.current, new Set(m.texts.map((t) => t.id)));
    lo = Math.max(lo, seconds.lo);
    if (seconds.hi < Infinity) room.push(seconds.hi);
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
      onTextsChange(textsRef.current.map((t) => (ids.has(t.id) ? { ...textFrom(t, msOf(t.start + d)), end: msOf(t.end + d) } : t)).sort((a, b) => a.start - b.start));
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
  /** Copied clips, texts, looks and captions, for Ctrl + V at the playhead, here or in another project (services/projectClipboard.ts). */
  const holdCopied = (m: Pick<CopiedPicture, 'clips' | 'texts' | 'looks' | 'captions'>) =>
    setCopied({ kind: 'picture', from: copyDesk?.from() ?? null, ...m, captionStyle, sounds: dubActions.current?.soundsOf(m.clips.map((c) => c.id)) ?? {} });
  /** Pasted from another project: picked once they are in the lists. */
  const pickWhenHere = useRef<string[]>([]);
  const copiedPicture = (): CopiedPicture | null => {
    const copied = copiedNow();
    return copied?.kind === 'picture' ? copied : null;
  };
  const copyKeys = (keys: string[]) => {
    const { clips, texts: copiedTexts, looks: copiedLooks, captions: caps } = membersOf(keys);
    const n = clips.length + copiedTexts.length + copiedLooks.length + caps.length;
    if (n === 0) return;
    holdCopied({ clips, texts: copiedTexts, looks: copiedLooks, captions: caps.map((i) => captionsRef.current[i]).map(({ start, end, text, look }) => ({ start, end, text, look })) });
    const as = caps.length === 0 ? '' : caps.length === n ? (n === 1 ? ' as a text' : ' as texts') : ', the captions as texts';
    setEditNote(`Copied ${n === 1 ? 'it' : `${n} things`}: Ctrl + V puts ${n === 1 ? 'it' : 'them'} at the playhead${as}, in this project or another.`);
  };
  /** Ctrl + X: what is picked goes, and Ctrl + V puts it at the playhead. Clips on a locked track, and captions, stay. */
  const cutKeys = (keys: string[]) => {
    const { clips, texts: cutTexts, looks: cutLooks, captions: caps } = membersOf(keys);
    const free = clips.filter((c) => !videoTracks?.locked?.includes(insertTrack(c)));
    const n = free.length + cutTexts.length + cutLooks.length;
    if (n === 0) {
      if (clips.length > 0) setEditNote(`V${insertTrack(clips[0])} is locked: unlock it to cut its clips.`);
      else if (caps.length > 0) setEditNote('A caption goes with its words: drag it to move it, or Delete takes it off.');
      return;
    }
    holdCopied({ clips: free, texts: cutTexts, looks: cutLooks, captions: [] });
    removeKeys([...free.map((c) => `c:${c.id}`), ...cutTexts.map((t) => `t:${t.id}`), ...cutLooks.map((l) => `l:${l.id}`)]);
    const stayed = clips.length - free.length + caps.length;
    setEditNote(`Cut ${n === 1 ? 'it' : `${n} things`}: Ctrl + V puts ${n === 1 ? 'it' : 'them'} at the playhead.${stayed > 0 ? ` ${stayed} stayed: captions, and clips on a locked track, are not cut.` : ''}`);
  };
  const pasteCopied = () => {
    const c = copiedPicture();
    if (!c) return;
    const at = clock.getLiveTime?.() ?? clock.currentTime;
    if (copyDesk && fromElsewhere(c, copyDesk.project)) {
      void copyDesk.paste(c, at).then((made) => {
        if (!made) return;
        setEditNote(made.note);
        pickWhenHere.current = made.picks;
      });
      return;
    }
    const first = Math.min(...[...c.clips, ...c.texts, ...c.looks, ...c.captions].map((x) => x.start));
    const made: string[] = [];
    if (c.clips.length > 0) {
      const clipFirst = Math.min(...c.clips.map((x) => x.start));
      made.push(...insertLane.pasteClips(c.clips, at + clipFirst - first, c.sounds).map((id) => `c:${id}`));
    }
    if (c.texts.length + c.captions.length > 0) {
      const fresh = [...c.texts, ...c.captions.map((cue) => textOfCaption(cue, c.captionStyle ?? captionStyle, ''))].map((t) => {
        const len = t.end - t.start;
        const start = msOf(Math.max(0, at + t.start - first));
        return { ...textFrom(t, start), id: crypto.randomUUID(), end: msOf(start + len) };
      });
      onTextsChange(putTexts(textsRef.current, fresh));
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
  /** `ripple`: what comes after the clips on their tracks moves up (Shift + Delete). */
  const removeKeys = (keys: string[], ripple = false) => {
    const m = membersOf(keys);
    if (m.clips.length > 0) insertLane.removeClips(new Set(m.clips.map((c) => c.id)), ripple);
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
    // Its caption just gone, a second Delete is for nothing: a dub line picked before it is not what the user sees picked.
    if (m.captions.length > 0) dubActions.current?.unpick();
    setFocus(m.captions.length > 0 ? 'caption' : null);
  };
  /** Every clip, text, look and caption picked (Ctrl + A). */
  const wholePicked = () => {
    const all = [...inserts.map((c) => `c:${c.id}`), ...texts.map((t) => `t:${t.id}`), ...looks.map((l) => `l:${l.id}`), ...captionsRef.current.map((_, n) => `s:${n}`)];
    const have = new Set(multiRef.current);
    return all.length > 0 && all.every((k) => have.has(k));
  };
  wholePickedRef.current = wholePicked;
  /** A drag of everything picked, started on one of them. */
  const startGroupDrag = (key: string, e: React.PointerEvent<HTMLElement>, lane: { timeAt: (x: number) => number; windowSeconds: number }) => {
    const keys = multiRef.current;
    if (keys.length < 2 || !keys.includes(key) || blade) return false;
    // Everything picked, the dub too: the whole timeline moves, by the lead-in (see the timeline's startLeadDrag); a click picks just that one.
    if (onLeadInChange && wholePicked() && dubActions.current?.allPicked()) {
      dubActions.current.leadDrag(e.clientX, () => setPickedKeys([key]));
      return true;
    }
    const { lo, hi, edges } = shiftRange(keys);
    const laneWidth = (e.currentTarget.closest('[data-lane-key]') as HTMLElement | null)?.getBoundingClientRect().width || 1;
    const snapWithin = snapRef.current ? (SNAP_PX / laneWidth) * lane.windowSeconds : 0;
    const t0 = lane.timeAt(e.clientX);
    const x0 = e.clientX;
    // Not on what moves along: the picked things' own edges.
    const others = snapMarks.current().filter((m) => !edges.some((edge) => Math.abs(edge - m.t) < 0.002));
    let moved = false;
    let by = 0;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < DRAG_PX) return;
      moved = true;
      const dt = lane.timeAt(ev.clientX) - t0;
      by = Math.max(lo, Math.min(hi, dt));
      // An edge of any of them lands on the playhead, or on anything a clip lands on, when near it.
      const near = snapWithin > 0 ? nearestMark(edges.map((edge) => edge + by), [{ t: playheadRef.current, name: 'playhead' }, ...others], snapWithin) : null;
      // Else by whole frames, as one thing alone goes.
      by = Math.max(lo, Math.min(hi, near ? by + near.by : Math.round(dt * timecodeFps()) / timecodeFps()));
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
  cutClips.current = (id) => cutKeys(keysFor(`c:${id}`));
  copyClips.current = (id) => copyKeys(keysFor(`c:${id}`));
  useEffect(() => {
    const keys = pickWhenHere.current;
    const here = new Set([...inserts.map((c) => `c:${c.id}`), ...texts.map((t) => `t:${t.id}`), ...looks.map((l) => `l:${l.id}`)]);
    if (keys.length === 0 || !keys.every((k) => here.has(k))) return;
    pickWhenHere.current = [];
    groupApi.current.pickMany(keys);
  }, [inserts, texts, looks]);
  // How it was left, for a project gone back to: what was picked is picked again.
  const leftWith = useRef<string[]>([]);
  leftWith.current = pickedKeys();
  const viewPage = `picks:${copyDesk?.timeline ?? 'main'}`;
  const [was] = useState(() => viewToRestore(copyDesk?.project, viewPage)?.picks ?? []);
  useEffect(() => {
    const id = copyDesk?.project;
    if (!id) return;
    // Its timeline has read its own by now (a child's state is made first).
    goingBackTo(null);
    const timer = was.length > 0 ? window.setTimeout(() => groupApi.current.pickMany(was), 0) : undefined;
    return () => {
      window.clearTimeout(timer);
      keepView(id, viewPage, { picks: leftWith.current });
    };
    // Once, as the window opens on a project or a timeline.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const seen = (kind: LaneKind, key: string) => isTrackShown(soundPage ? soundTracks : trackView, { key: `x:${key}`, kind });
  laneSeen.current = seen;
  const clipLaneKey = (c: VideoInsert) => (insertTrack(c) === 1 ? 'video' : `video-track-${insertTrack(c)}`);
  const textLaneKey = (t: TextItem) => (t.screen ? 'screenText' : t.sub2 ? 'sub2' : t.copy ? `copy:${copyLaneOf(t.copy)}` : t.kinetic ? `kinetic:${t.kinetic.row}` : t.behind ? 'textsBehind' : 'texts');
  /** Every clip, text, look and caption on a track in sight, as keys. */
  const keysInSight = (): string[] => {
    return [
      ...inserts.filter((c) => seen('video', clipLaneKey(c))).map((c) => `c:${c.id}`),
      ...texts.filter((t) => seen('text', textLaneKey(t))).map((t) => `t:${t.id}`),
      ...(seen('video', 'looks') ? looks.map((l) => `l:${l.id}`) : []),
      ...(seen('captions', 'captions') ? captionsRef.current.map((_, n) => `s:${n}`) : []),
    ];
  };
  // What goes out of sight is not picked any more.
  useEffect(() => {
    // A piece of V1, or an empty stretch of it.
    if (focus === 'main' && !seen('video', 'video')) return unpick();
    const now = pickedKeys();
    const there = new Set(keysInSight());
    const kept = now.filter((key) => there.has(key));
    if (kept.length === now.length) return;
    if (kept.length > 0) return setPickedKeys(kept);
    setMulti([]);
    unpick();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackView, soundTracks, soundPage]);
  // A clip or a text just put on a track out of sight, and picked: its track comes into sight with it.
  const freshKey = useFresh(useMemo(() => [...inserts.map((c) => `c:${c.id}`), ...texts.map((t) => `t:${t.id}`)], [inserts, texts]));
  useEffect(() => {
    if (!primaryKey || !freshKey(primaryKey) || keysInSight().includes(primaryKey)) return;
    const id = primaryKey.slice(2);
    const clip = primaryKey.startsWith('c:') ? inserts.find((c) => c.id === id) : undefined;
    const text = primaryKey.startsWith('t:') ? texts.find((t) => t.id === id) : undefined;
    const lane = clip ? clipLaneKey(clip) : text ? textLaneKey(text) : null;
    if (lane) dubActions.current?.showTracks([`x:${lane}`]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primaryKey, inserts, texts]);
  groupKeys.current = {
    // Only what is in sight: Delete after it must not take what nobody sees.
    selectAll: () => setPickedKeys(keysInSight()),
    copy: () => copyKeys(pickedKeys()),
    cut: () => cutKeys(pickedKeys()),
    paste: pasteCopied,
    canPaste: () => copiedPicture() !== null,
    nudge: (frames: number) => shiftKeysBy(pickedKeys(), frames / timecodeFps()),
    remove: (ripple = false) => removeKeys(multiRef.current, ripple),
    onCaption: () => Boolean(captionsRef.current[picked]),
    onText: () => textPicked !== null,
    removePicked: () => {
      const keys = pickedKeys();
      if (keys.length > 0) removeKeys(keys);
    },
    duplicate: () => {
      const keys = pickedKeys();
      const m = membersOf(keys);
      if (m.clips.length === 1 && m.texts.length + m.looks.length === 0) return insertLane.duplicate(m.clips[0].id);
      const all = [...m.clips.map((c) => [c.start, videoInsertEnd(c, insertLimit)]), ...m.texts.map((t) => [t.start, t.end]), ...m.looks.map((l) => [l.start, l.end])];
      if (all.length === 0) return;
      // Copies right after the last of them, their gaps kept, each with its own sound.
      const by = msOf(Math.max(...all.map((s) => s[1])) - Math.min(...all.map((s) => s[0])));
      const made: string[] = m.clips.length ? insertLane.pasteClips(m.clips, Math.min(...m.clips.map((c) => c.start)) + by).map((id) => `c:${id}`) : [];
      const texts2 = m.texts.map((t) => ({ ...textFrom(t, msOf(t.start + by)), id: crypto.randomUUID(), end: msOf(t.end + by) }));
      if (texts2.length) onTextsChange(putTexts(textsRef.current, texts2));
      const looks2 = m.looks.map((l) => ({ ...l, id: crypto.randomUUID(), start: msOf(l.start + by), end: msOf(l.end + by) }));
      if (looks2.length) changeLooks([...looks, ...looks2]);
      made.push(...texts2.map((t) => `t:${t.id}`), ...looks2.map((l) => `l:${l.id}`));
      if (made.length) window.setTimeout(() => groupApi.current.pickMany(made), 0);
    },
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
    pickCaption(at, { start, end, text: 'New caption' });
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
  /** ST2: the original's words or an .srt, as a second subtitle track. A track made again keeps the look it had. */
  const sub2Now = texts.filter((t) => t.sub2);
  const putSub2 = (cues: PlainCue[], from: string) => {
    if (cues.length === 0) return setEditNote(`${from} has no subtitles to put in.`);
    onTextsChange([...textsRef.current.filter((t) => !t.sub2), ...secondSubtitles(cues, sub2Now[0] ? lookOfText(sub2Now[0]) : null)].sort((a, b) => a.start - b.start));
    setEditNote(`${cues.length} second subtitles from ${from}, under the captions and in the MP4. Click one to change its look; right-click it to give that look to all.`);
  };
  const sub2Look = (item: TextItem) => {
    const look = lookOfText(item);
    onTextsChange(textsRef.current.map((t) => (t.sub2 ? { ...look, id: t.id, text: t.text, start: t.start, end: t.end, sub2: true, ...(t.twin && { twin: true }) } : t)));
  };
  const sub2File = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.srt';
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) void file.text().then((srt) => putSub2(cuesFromSrtText(srt), file.name)).catch((err) => setEditNote(`${file.name} could not be read: ${err instanceof Error ? err.message : String(err)}`));
    };
    input.click();
  };
  const sub2Menu = (): MenuItem[] => [
    { label: `${sub2Now.length ? 'Make again' : 'Second subtitles'}: the original's words${script?.language ? ` (${languageName(script.language)})` : ''}`, icon: Captions, on: () => putSub2(cuesFromWords(script?.lines ?? []), 'the original'), disabled: !script?.lines.some((l) => l.original.length) },
    { label: `${sub2Now.length ? 'Replace with' : 'Second subtitles from'} an SRT file…`, icon: FileText, on: sub2File },
    ...(sub2Now.length ? [{ label: 'Take the second subtitles off', icon: CaptionsOff, on: () => onTextsChange(textsRef.current.filter((t) => !t.sub2)), danger: true }] : []),
  ];
  wholeMenu.current = (t, where) =>
    whole
      ? [
          { label: `Cut every track ${where}`, icon: Scissors, shortcut: where === 'here' ? undefined : 'Ctrl Shift B', on: () => wholeOps.current.cutAll(t) },
          { label: `Hold everything after ${where === 'here' ? 'here' : 'the playhead'}`, icon: ArrowRightToLine, shortcut: where === 'here' ? undefined : 'Y', on: () => { setHoldAt(null); wholeOps.current.hold(t); } },
        ]
      : [];
  /** The right-click menu's title and entries, as Resolve groups them: edit, add, move, delete. */
  const laneMenuOf = (menu: LaneMenuAt): { title: string; groups: MenuItem[][] } | null => {
    const copied = copiedNow();
    const paste: MenuItem = {
      label: `Paste at playhead${fromElsewhere(copied, copyDesk?.project) ? ` from “${copied!.from!.name}”` : ''}`,
      icon: ClipboardPaste,
      shortcut: 'Ctrl V',
      on: () => (copied?.kind === 'picture' ? pasteCopied() : dubActions.current?.paste()),
      disabled: copied === null,
    };
    const playHere: MenuItem = { label: 'Move the playhead here', icon: Play, on: () => actions.current.onSeek(menu.t) };
    /** Opened on the track's name: things go at the playhead. */
    const where = menu.head ? 'at the playhead' : 'here';
    if (menu.kind === 'v1') {
      const ops = v1Ops.current;
      if (menu.gap)
        return {
          title: 'Empty stretch of V1',
          groups: [[{ label: 'Close the gap', icon: ArrowRightToLine, shortcut: 'Del', on: () => ops.remove(true) }], [playHere]],
        };
      const piece = menu.piece && pieces.find((p) => Math.abs(p.start - menu.piece!.start) < 1e-3);
      if (!piece) return null;
      return {
        title: `V1 piece · ${(piece.end - piece.start).toFixed(1)} s`,
        groups: [
          [
            { label: 'Split here', icon: Scissors, on: () => ops.split(menu.t) },
            { label: 'Join with its neighbour', icon: Merge, on: () => ops.join() },
            { label: 'Adjustment clip over it', icon: Contrast, on: () => adjustment.current(piece.start, piece.end) },
            { label: 'Swap with the one before', icon: ArrowLeftRight, shortcut: 'Ctrl Shift ,', on: () => editKeys.current.swap(-1), disabled: piece === pieces[0] },
            { label: 'Swap with the one after', icon: ArrowLeftRight, shortcut: 'Ctrl Shift .', on: () => editKeys.current.swap(1), disabled: piece === pieces[pieces.length - 1] },
            ...(!piece.removed
              ? v1RenderOps.current.share(piece) !== null
                ? [{ label: 'Stop rendering', icon: Zap, on: () => v1RenderOps.current.stop(piece) }]
                : [
                    { label: v1RenderOps.current.state(piece) === 'old' ? 'Render in place again' : v1RenderOps.current.state(piece) === 'ready' ? 'Rendered in place' : 'Render in place', icon: Zap, on: () => v1RenderOps.current.start(piece), disabled: v1RenderOps.current.state(piece) === 'ready' || !videoFile },
                    ...(v1RenderOps.current.state(piece) !== 'none' ? [{ label: 'Back to the original', icon: RotateCcw, on: () => v1RenderOps.current.off(piece) }] : []),
                  ]
              : []),
            ...(soundApart(piece) ? [{ label: 'Sound back with the picture', icon: AudioLines, on: () => v1Sound.current.reset(pieces.indexOf(piece)) }] : []),
          ],
          wholeMenu.current(menu.t, 'here'),
          [playHere, { label: piece.removed ? 'Put back in the MP4' : 'Leave out of the MP4 only', icon: piece.removed ? Eye : EyeOff, on: () => ops.toggle() }],
          [
            { label: 'Delete, leave the gap', icon: Trash2, shortcut: piece.removed ? undefined : 'Del', on: () => (piece.removed ? ops.remove(true) : ops.remove(false)), disabled: pieces.length < 2 || piece.removed, danger: true },
            { label: 'Delete and close the gap', icon: Trash2, shortcut: 'Shift Del', on: () => ops.remove(true), disabled: pieces.length < 2, danger: true },
          ],
        ],
      };
    }
    if (menu.kind === 'caption') {
      const cue = captionsRef.current[menu.index];
      if (!cue) return null;
      const keys = keysFor(`s:${menu.index}`);
      const inside = menu.t > cue.start + 0.05 && menu.t < cue.end - 0.05;
      return {
        title: cue.text.replace(/\n/g, ' ') || 'Caption',
        groups: [
          [
            { label: 'Split here', icon: Scissors, on: () => captionOps.current.split(menu.index, onFrame(menu.t)), disabled: !inside },
            { label: 'Join with the next', icon: Merge, on: () => captionOps.current.join(menu.index), disabled: menu.index >= captionsRef.current.length - 1 },
            ...(onItsWords(captionsRef.current, menu.index, captionWords) ? [{ label: 'Back on its words', icon: CaptionVoiceIcon, on: () => saveCaptions(captionsRef.current.map((c, n, all) => (n === menu.index ? onItsWords(all, n, captionWords) ?? c : c))) }] : []),
          ],
          [{ label: keys.length > 1 ? `Copy ${keys.length} picked, to paste as texts` : 'Copy, to paste as a text', icon: Copy, shortcut: 'Ctrl C', on: () => copyKeys(keys) }, paste],
          [
            {
              label: `${cue.off ? 'Turn on' : 'Turn off'}${keys.length > 1 ? ` ${keys.length} picked` : ' this line'}`,
              icon: cue.off ? Captions : CaptionsOff,
              on: () => turnCaptions(keys.filter((k) => k.startsWith('s:')).map((k) => Number(k.slice(2))), !cue.off),
            },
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
        const ids = new Set(membersOf(keys).texts.filter((t) => !t.screen && !t.sub2 && !t.copy).map((t) => t.id));
        onTextsChange(textsRef.current.map((t) => (ids.has(t.id) ? { ...t, behind } : t)));
      };
      const duplicate = () => {
        const len = item.end - item.start;
        const start = msOf(Math.max(0, Math.min(length - len, item.end)));
        const copy = { ...textFrom(item, start), id: crypto.randomUUID(), end: msOf(start + len) };
        onTextsChange(putTexts(textsRef.current, [copy]));
        setSelectedTextId(copy.id);
        setFocus('text');
      };
      return {
        title: item.text.replace(/\n/g, ' ') || 'Text',
        groups: [
          [
            { label: 'Edit text', icon: Pencil, on: () => pickKey(`t:${item.id}`) },
            ...(item.comp ? [{ label: 'Open in Motion', icon: Orbit, on: () => openInMotion.current(item.id) }] : []),
            ...(item.copy?.graphic ? [{ label: 'Change in Copy animation', icon: Layers, on: () => { openPageRef.current('copy'); showGraphic(item.copy!.graphic!); } }] : []),
            { label: 'Duplicate after it', icon: CopyPlus, on: duplicate },
            { label: 'Cut', icon: Scissors, shortcut: 'Ctrl X', on: () => cutKeys(keys) },
            { label: 'Copy', icon: Copy, shortcut: 'Ctrl C', on: () => copyKeys(keys) },
            paste,
          ],
          [
            { label: 'Split here', icon: Scissors, on: () => splitTextAt.current(item.id, onFrame(menu.t)), disabled: !textCuts(item) || menu.t < item.start + MIN_TEXT || menu.t > item.end - MIN_TEXT },
            { label: item.sub2 ? 'Join with the next' : 'Join with its other half', icon: Merge, on: () => joinTextAt(item.id), disabled: !joinTexts(textsRef.current, item.id) },
          ],
          ...(item.sub2 ? [[{ label: 'This look on every second subtitle', icon: Palette, on: () => sub2Look(item) }]] : []),
          ...(item.screen || item.sub2 || item.copy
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
          [{ label: `Add a caption ${where}`, icon: Plus, on: () => addCaptionAt(menu.t) }, paste, ...(menu.head ? [] : [playHere])],
          ...(menu.head ? [] : [wholeMenu.current(menu.t, 'here')]),
          [{ label: 'Pick every caption', icon: ListChecks, on: () => setPickedKeys(captionsRef.current.map((_, n) => `s:${n}`)), disabled: captionsRef.current.length === 0 }],
          [
            { label: captionsOff ? 'Turn the SRT on' : 'Turn the SRT off', icon: captionsOff ? Captions : CaptionsOff, on: toggleCaptionsTrack },
            ...(captionsRef.current.some((c) => c.off) ? [{ label: 'Turn every line on', icon: Captions, on: () => turnCaptions(captionsRef.current.map((_, n) => n), false) }] : []),
          ],
          sub2Menu(),
          ...(over.length
            ? [CAPTIONS_UNDER.map(([id, label]) => ({ label: `Under a copied animation: ${label.toLowerCase()}`, icon: captionsUnder === id ? Check : undefined, on: () => setCaptionsUnder(id) }))]
            : []),
        ],
      };
    }
    const onLane = textsRef.current.filter((t) =>
      menu.copy ? Boolean(t.copy) && copyLaneOf(t.copy!) === menu.copy : menu.lane === 'sub2' ? t.sub2 : menu.lane === 'screen' ? t.screen : !t.screen && !t.sub2 && !t.copy && Boolean(t.behind) === (menu.lane === 'behind')
    );
    const name = menu.copy ? `${languageName(menu.copy.split('#')[0])} · copied` : menu.lane === 'sub2' ? 'Second subtitles' : menu.lane === 'screen' ? 'Screen text' : menu.lane === 'behind' ? 'T2 · behind' : 'T1 · text';
    return {
      title: `${name} · ${formatCaptionTime(menu.t)}`,
      groups: [
        ...(menu.lane === 'sub2' ? [sub2Menu()] : []),
        [...(menu.lane === 'screen' || menu.lane === 'sub2' || menu.copy ? [] : [{ label: `Add a text ${where}`, icon: Plus, on: () => addTextAt(menu.t, menu.lane === 'behind') }]), paste, ...(menu.head ? [] : [playHere])],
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
  const motionOpen = pageOpen && panel === 'motion';
  // The Effects page open: the Inspector stays on what is picked, on the tab where its animation is set
  // (a text's Animation, a caption's Motion; nothing picked, every caption's under Captions).
  const motionKind = !motionOpen ? null : shown === 'text' ? 'text' : shown === 'caption' ? 'caption' : shown === null ? 'project' : null;
  useEffect(() => {
    if (!motionKind) return;
    setInspectorTab((was) => ({ ...was, [motionKind]: motionKind === 'text' ? 'animation' : motionKind === 'caption' ? 'motion' : 'captions' }));
  }, [motionKind]);
  // The Screen page with a find picked: the Inspector sets that find.
  const screenOpen = panels.screen;
  const copyOpen = screenOpen && copyPage && Boolean(copyG.graphic);
  const screenFind = screenOpen && !copyPage ? shownScreen.picked : null;
  // Drawing on the picture ends when the Screen page is put away.
  const { drawing: screenDrawing, setDrawing: setScreenDrawing } = screen;
  useEffect(() => {
    if (!screenOpen && screenDrawing) setScreenDrawing(false);
  }, [screenOpen, screenDrawing, setScreenDrawing]);
  // The Inspector's tabs: by what is picked (the project with nothing picked); the Motion page and a dub line have their own.
  const tabKind: keyof typeof INSPECTOR_TABS | null = screenFind || copyOpen || (multi.length > 1 && groupIds.clips.size === multi.length) ? null : shown === null ? 'project' : shown === 'clip' || shown === 'text' || shown === 'caption' || shown === 'main' || shown === 'look' ? shown : null;
  const tabNow = tabKind ? (inspectorTab[tabKind] ?? INSPECTOR_TABS[tabKind][0].id) : '';
  // A part of the picked text clicked on the Viewer (a bar, its box): the Inspector shows the text's own look, where that part's rows are.
  const pickedTextPart = useTextPart(selectedTextId);
  useEffect(() => {
    if (pickedTextPart) setInspectorTab((was) => (was.text === 'style' ? was : { ...was, text: 'style' }));
  }, [pickedTextPart?.n]);
  /** Each tab with how many are on it, or ◆ when it holds keyframes (Inspector, 2026-12-19). */
  const tabsShown = tabKind
    ? INSPECTOR_TABS[tabKind].filter((tab) => !(tabKind === 'clip' && tab.id === 'color' && insertLane.picked?.still === 'blur')).map((tab) => {
        let badge: string | undefined;
        if (tabKind === 'clip' && tab.id === 'effects' && insertLane.picked) {
          const c = insertLane.picked;
          const end = videoInsertEnd(c, insertLimit);
          const n = looks.filter((l) => l.start < end && l.end > c.start).length + [c.chroma, c.glitch, c.motionBlur, ...(c.effects ?? [])].filter(Boolean).length;
          if (n) badge = String(n);
        } else if (tabKind === 'clip' && tab.id === 'video' && insertLane.picked?.keys && Object.values(insertLane.picked.keys).some((k) => k?.length)) badge = '◆';
        else if (tabKind === 'main' && tab.id === 'effects' && v1.fx?.some((e) => e.effects || e.chroma || e.glitch || e.motionBlur)) badge = String(v1.fx.filter((e) => e.effects || e.chroma || e.glitch || e.motionBlur).length);
        else if (tabKind === 'clip' && tab.id === 'color' && insertLane.picked?.look) badge = '1';
        else if (tabKind === 'main' && tab.id === 'cuts' && cutFx.length) badge = String(cutFx.length);
        else if (tabKind === 'text' && tab.id === 'position' && pickedText?.keys && Object.values(pickedText.keys).some((k) => k?.length)) badge = '◆';
        else if (tabKind === 'caption' && tab.id === 'words' && picked >= 0) {
          const n = Object.keys(cues[picked]?.words ?? {}).length;
          if (n) badge = String(n);
        }
        // An icon's first tab is the icon itself.
        const named = tabKind === 'text' && tab.id === 'text' && pickedText?.icon ? { ...tab, label: 'Icon', icon: Shapes, hint: 'Which icon, its lines, size and colours' } : tab;
        return badge ? { ...named, badge } : named;
      })
    : [];
  /** Several clips picked, and nothing else: the Inspector sets them all at once. */
  const multiClips = multi.length > 1 && !compoundPicked && groupIds.clips.size === multi.length ? inserts.filter((c) => groupIds.clips.has(c.id)) : null;
  /** Who is picked, for the Inspector's top: its kind, name, where it sits and when. */
  const span = (a: number, b: number) => `${formatTimecode(a)} → ${formatTimecode(b)} · ${(Math.max(0, b - a)).toFixed(1)} s`;
  const identity: { icon: React.ComponentType<{ className?: string }>; name: string; where: string; at: number } | null =
    screenFind || copyOpen || multi.length > 1
      ? null
      : shown === 'clip' && insertLane.picked
        ? (() => {
            const c = insertLane.picked;
            const what = c.still === 'image' ? ' · picture' : c.still === 'solid' ? ' · solid colour' : c.still === 'blur' ? ' · blur box' : c.freeze ? ' · freeze frame' : insertFrom(c) > 0 ? ` · from ${formatTimecode(insertFrom(c))} of the file` : '';
            return { icon: Film, name: c.file.name, where: `V${insertTrack(c)} · ${span(c.start, videoInsertEnd(c, insertLimit))}${what}`, at: c.start };
          })()
        : shown === 'text' && pickedText
          ? {
              icon: pickedText.icon ? Shapes : Type,
              name: pickedText.text.replace(/\n/g, ' / ') || 'Empty',
              where: `${pickedText.copy ? 'Copy' : pickedText.screen ? 'Screen' : pickedText.behind ? 'T2' : 'T1'} · ${span(pickedText.start, pickedText.end)}`,
              at: pickedText.start,
            }
          : shown === 'caption' && cues[picked]
            ? { icon: Subtitles, name: cues[picked].text.replace(/\n/g, ' / ') || 'Empty', where: `${picked + 1} of ${cues.length} · ${span(cues[picked].start, cues[picked].end)}`, at: cues[picked].start }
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
    const shown = showCaptions && !captionsOff ? cuesOnPicture : [];
    // An effect previewed on the captions: its sample stands in for them.
    if (preview?.motionText && !preview.hideText) return [];
    if (!preview?.style) return shown;
    const t = clock.currentTime;
    if (heldCues.some((c) => c.start <= t && t < c.end)) return heldCues;
    const text = cues[selected]?.text || cues.find((c) => c.start >= t)?.text || cues[0]?.text || 'Captions look like this';
    return [...heldCues, { start: t - 1, end: t + 1, text }].sort((a, b) => a.start - b.start);
  })();
  // Where an effect card puts its animation follows what is picked: a text, one caption, else every caption (2026-12-19).
  // Several captions (or texts) picked together all get it (2026-12-23); every caption picked is the same as none: the one for all.
  const pickedCaptions = shown !== 'caption' ? [] : multi.length > 1 && groupIds.captions.has(String(picked)) ? [...groupIds.captions].map(Number) : [picked];
  const everyCaption = pickedCaptions.length > 1 && pickedCaptions.length >= captions.length;
  /** What is picked on ST1, in words. */
  const captionsPicked = everyCaption ? `all ${captions.length} captions` : pickedCaptions.length > 1 ? `${pickedCaptions.length} picked captions` : `caption ${selected + 1}`;
  const pickedTextIds = shown !== 'text' || !pickedText ? new Set<string>() : multi.length > 1 && groupIds.texts.has(pickedText.id) ? groupIds.texts : new Set([pickedText.id]);
  const textsPicked = pickedTextIds.size > 1 ? `${pickedTextIds.size} picked texts` : `“${(pickedText?.text || 'Empty').replace(/\n/g, ' / ')}”`;
  const motionWhere: MotionTarget = shown === 'text' && pickedText ? 'text' : shown === 'caption' && motionCaption && !everyCaption ? 'caption' : 'all';
  const motionNow = motionWhere === 'text' ? (pickedText?.preset ?? '') : motionWhere === 'caption' ? (motionCaption?.motion ?? '') : captionStyle.motion;
  const handPicked = captions.filter((c) => c.motion).length;
  /** Keeps what changed: the style for all, the captions, or both. */
  const keepCaptionLook = (next: { style: CaptionStyle; captions: EditedSubtitle[] }) => {
    if (next.style !== captionStyle) onCaptionStyleChange(next.style);
    if (next.captions !== captions) saveCaptions(next.captions);
  };
  const applyMotion = (id: string) => {
    if (motionWhere === 'text') onTextsChange(textsRef.current.map((t) => (pickedTextIds.has(t.id) ? withMotion(t, id) : t)));
    else if (motionWhere === 'caption') keepCaptionLook(motionOnCaptions(captionStyle, captions, pickedCaptions, id));
    else applyMotionToAll(id);
  };
  /** The animation's length, letter gap, order, way out and curves: the picked text's own, else every caption's. */
  const applyTune = (tune: MotionTune) => {
    if (motionWhere === 'text') onTextsChange(textsRef.current.map((t) => (pickedTextIds.has(t.id) ? { ...t, tune: Object.keys(tune).length ? tune : undefined } : t)));
    else onCaptionStyleChange(withCaptionTune(captionStyle, tune));
  };
  /** Every caption gets this animation: hand picks, Smart Auto and Take turns let go. */
  const applyMotionToAll = (id: string) => {
    keepCaptionLook(motionOnEvery(captionStyle, captions, id));
  };
  // The Effects Library: counts by each kind in the tree (the matches while searching), and what each kind shows.
  const libraryWords = libraryQuery.trim().toLowerCase();
  const searching = libraryWords.length > 0;
  /** Titles or Effects open, not searching: their kinds show beside the rail, or as a dropdown when there is no room. */
  const subPage: TreeParent | null = pageOpen && (!searching || searchKind === panel) && (panel === 'titles' || panel === 'text' || isEffectsPage(panel)) ? panel : null;
  /** Effects, not searching: its three kinds in one tree. */
  const effectsTree = !searching && subPage !== null && isEffectsPage(subPage);
  /** Room for the list beside the rail and still two cards across (a title card is 128 px at least, an effect 96). */
  const listFits = effectsTree ? libraryShown - railWidth - EFFECTS_TREE_WIDTH >= 180 : libraryShown - railWidth - SUB_LIST_WIDTH >= (panel === 'titles' || panel === 'text' ? 290 : 226);
  const subsShown: 'list' | 'bar' = !subFolded && listFits ? 'list' : 'bar';
  const madeTransitions = useTransitions().length;
  const transitionSubs = useMemo<LibrarySub[]>(() => transitionKinds(Boolean(onCutFxChange), madeTransitions).map((k) => ({ ...k, label: k.id })), [Boolean(onCutFxChange), madeTransitions]); // eslint-disable-line react-hooks/exhaustive-deps
  const effectsPages = [
    { id: 'motion', label: 'Text animations', subs: motionSubs, total: motionSubs.slice(2).reduce((n, s) => n + s.count, 0) },
    { id: 'clipfx', label: 'Clip effects', subs: CLIP_FX_SUBS, total: CLIP_FX_SUBS.reduce((n, s) => n + s.count, 0) },
    { id: 'transitions', label: 'Transitions', subs: transitionSubs, total: transitionSubs.reduce((n, s) => n + s.count, 0) },
  ];
  const effectsPage = effectsPages.find((p) => p.id === subPage) ?? effectsPages[0];
  /** The Texts page's kinds; Mine as kept on this computer now. */
  const textSubs: LibrarySub[] = subPage === 'text' ? textKindCounts(searching ? libraryQuery : '').map(({ id, count }) => ({ id, label: id, count, gapBefore: id === TEXT_MINE })) : [];
  const subProps = {
    title: subPage === 'titles' ? 'Titles' : subPage === 'text' ? 'Texts' : effectsPage.label,
    subs: subPage === 'titles' ? titleSubs : subPage === 'text' ? textSubs : effectsPage.subs,
    total: subPage === 'titles' || subPage === 'text' ? (subPage === 'text' ? textSubs : titleSubs).reduce((n, s) => n + s.count, 0) : effectsPage.total,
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
  // Read when the search or the Icons page first needs them.
  const { icons } = useIcons(searching || panel === 'icons' || draggingCard()?.startsWith('icon:') === true);
  const named = (name: string) => name.toLowerCase().includes(libraryWords);
  const libCount: Partial<Record<PanelId, number>> = searching
    ? {
        media: media.filter((m) => named(mediaWords(m))).length,
        audio: audioItems.filter((m) => named(mediaWords(m))).length,
        captions: cues.filter((c) => named(c.text)).length,
        style: findCaptionLooks(libraryWords).length,
        titles: findTitles(libraryWords).length,
        text: textsNow.filter((t) => named(t.text)).length + findTextCards(libraryWords),
        icons: icons ? findIcons(icons, libraryWords).length : 0,
        motion: findMotions(libraryWords).length,
        clipfx: findClipFx(libraryWords).length,
        transitions: findTransitions(libraryWords).length,
        filters: findLooks(libraryWords).length,
      }
    : {};
  /** The page open at the left, and the rail button it is under. */
  const pageNow: PageId = panels.chat ? 'chat' : panels.script ? 'script' : panels.captions ? 'captions' : panels.suggest ? 'suggest' : panels.say ? 'say' : panels.story ? 'story' : panels.format ? 'format' : panels.fix ? 'fix' : panels.screen ? (copyPage ? 'copy' : 'screen') : panel;
  const section = sectionOf(pageNow);
  /** Color is the page now, and whether its strip of shots stands in the timeline's place. */
  const colorPage = wideColor && leftOpen && section.id === 'color';
  const timelineAway = colorPage && !colorTimeline;
  /** Where Color or the Sound page was opened from: Esc goes back there. */
  const beforePage = useRef<{ page: PageId; open: boolean } | null>(null);
  /** Opens a page at the left, with what belongs to it at the right. */
  const openPage = (page: PageId) => {
    const to = sectionOf(page).id;
    if ((to === 'color' || page === 'mix') && !colorPage && !soundPage) beforePage.current = { page: pageNow, open: leftOpen };
    setLibraryQuery('');
    setSearchKind(null);
    setLastPage((was) => ({ ...was, [to]: page }));
    if (page === 'chat') showPanel('chat', true);
    else if (page === 'script') showPanel('script', true);
    else if (page === 'captions') showPanel('captions', true);
    else if (page === 'suggest' || page === 'say' || page === 'story' || page === 'format' || page === 'fix') showPanel(page, true);
    else if (page === 'screen' || page === 'copy') {
      setCopyPage(page === 'copy');
      showPanel('screen', true);
    } else {
      setPanel(page);
      showPanel('library', true);
      if (page === 'titles' || page === 'text' || isEffectsPage(page)) setLibrarySub((was) => ({ ...was, [page]: null }));
    }
    if (page === 'captions') return; // The effect below brings every caption's settings.
    if (to === 'captions' && shown !== 'caption') showAllCaptions();
    // Color works on the look under the playhead, if there is one.
    if (to === 'color') {
      const at = lookAt(looks, clock.currentTime);
      if (at && shown !== 'look') pickLook(at.id);
    }
  };
  openPageRef.current = openPage;
  leaveWhole.current = () => {
    if (!colorPage && !soundPage) return false;
    const back = beforePage.current;
    beforePage.current = null;
    if (back?.open && back.page !== 'mix' && sectionOf(back.page).id !== 'color') openPage(back.page);
    else showPanel('library', false);
    return true;
  };
  // The Formats window's Use on this video: now, or as Video edit opens for it.
  useEffect(() => {
    const onFormat = () => {
      if (formatPageAsked()) openPageRef.current('format');
    };
    onFormat();
    window.addEventListener(USE_FORMAT_EVENT, onFormat);
    return () => window.removeEventListener(USE_FORMAT_EVENT, onFormat);
  }, []);
  /** A rail button: its last page; a second click puts the panel away and leaves the rail. */
  const openSection = (id: SectionId) => {
    if (leftOpen && section.id === id) {
      if (panels.chat) showPanel('chat', false);
      else if (panels.script) showPanel('script', false);
      else if (panels.captions) showPanel('captions', false);
      else if (panels.suggest) showPanel('suggest', false);
      else if (panels.say) showPanel('say', false);
      else if (panels.story) showPanel('story', false);
      else if (panels.format) showPanel('format', false);
      else if (panels.fix) showPanel('fix', false);
      else if (panels.screen) showPanel('screen', false);
      else showPanel('library', false);
      return;
    }
    openPage(lastPage[id] ?? SECTIONS.find((s) => s.id === id)!.pages[0].id);
  };
  const showAllCaptions = () => {
    unpick();
    setInspectorTab((was) => ({ ...was, project: 'captions' }));
  };
  // Captions open (its button, Shift + C, the status bar): every caption's settings at the right, unless one is picked.
  // Another panel: the project's own settings again, so they are not left there.
  const captionsWere = useRef(panels.captions);
  useEffect(() => {
    if (panels.captions === captionsWere.current) return;
    captionsWere.current = panels.captions;
    if (panels.captions) {
      if (shown !== 'caption') showAllCaptions();
    } else if (!pageOpen || (panel !== 'motion' && sectionOf(panel).id !== 'captions')) setInspectorTab((was) => (was.project === 'captions' ? { ...was, project: 'mp4' } : was));
  }, [panels.captions]);
  useEffect(() => {
    if (pageOpen && panel !== 'motion' && sectionOf(panel).id !== 'captions') setInspectorTab((was) => (was.project === 'captions' ? { ...was, project: 'mp4' } : was));
  }, [panel, pageOpen]);
  /** A new Colour grade at the playhead, picked. */
  const addGrade = () => {
    // On the Color page a grade is for the shot at the playhead, as a clip's is in Resolve.
    const shot = colorPage && shots[shotAt(shots, clock.currentTime)];
    if (shot && !shot.look && shot.end - shot.start >= 0.1) return addAdjustment(shot.start, shot.end);
    const grade = newLook('grade', clock.currentTime, length);
    changeLooks([...looksRef.current.looks, grade]);
    pickLook(grade.id);
    showPanel('inspector', true);
  };
  /** An adjustment clip: a grade on the FX lane over a stretch, which colours V1 and every clip under it. */
  const addAdjustment = (start: number, end: number) => {
    const made = { ...newLook('grade', start, length), start: Math.max(0, start), end: Math.min(length, end) };
    if (made.end - made.start < 0.1) return;
    changeLooks([...looksRef.current.looks, made]);
    pickLook(made.id);
    showPanel('inspector', true);
  };
  adjustment.current = addAdjustment;
  useEffect(() => setPicking(null), [shown, selectedLookId, insertLane.picked?.id]);
  /** The clip an effect goes on: the picked one, else the top one under the playhead on an unlocked track. */
  const clipForFx =
    insertLane.picked ??
    [...inserts]
      .filter((c) => c.start <= clock.currentTime && clock.currentTime < videoInsertEnd(c, insertLimit) && !videoTracks?.locked?.includes(insertTrack(c)))
      .sort((a, b) => insertTrack(b) - insertTrack(a))[0] ??
    null;
  /** V1 takes the effect when it is what is picked, or no clip is over it at the playhead. */
  const fxOnV1 = Boolean(onMainTransformChange) && !v1Off && (shown === 'main' || !clipForFx) && clock.currentTime < length;
  const v1PieceNow = v1PickNow ?? pieces.find((p) => clock.currentTime >= p.start && clock.currentTime < p.end) ?? null;
  /** An effect on the V1 piece at `time` (or the one picked), its card opened; one that is on already only opens. */
  const addV1Fx = (id: ClipFxId, time?: number) => {
    const def = CLIP_FX.find((f) => f.id === id)!;
    const piece = time === undefined ? v1PieceNow : pieces.find((p) => time >= p.start && time < p.end) ?? null;
    const span = v1Scope === 'whole' || !piece ? { start: 0, end: length } : piece;
    const now = v1FxOn(v1.fx, span);
    const made: Partial<Record<ClipFxId, Partial<V1FxSettings>>> = {
      chroma: { chroma: { color: '#00ff00', strength: 0.5, spill: 0.5 } },
      glitch: { glitch: { amount: 0.5, every: 1.2, seed: Math.round(span.start * 1000) % 1e5 } },
      motionBlur: { motionBlur: 0.5 },
      stabilise: { stabilise: true },
      ramp: { ramp: RAMP_PRESETS[0].points(span.end - span.start) },
    };
    const patch = made[id];
    if (patch && !(Object.keys(patch) as (keyof V1FxSettings)[]).some((k) => now[k])) onMainTransformChange?.({ ...v1, fx: setV1Fx(cleanV1Fx(v1.fx), span, patch) }, v1Keys);
    setMulti([]);
    if (time !== undefined) onSeek(time);
    setFocus('main');
    showPanel('inspector', true);
    setInspectorTab((was) => ({ ...was, main: def.tab }));
    setClipFocus((was) => ({ card: def.card, n: (was?.n ?? 0) + 1 }));
  };
  const addClipFx = (id: ClipFxId, clip: VideoInsert | null = clipForFx) => {
    if (id === 'blur') {
      void insertLane.addMade('blur').then(() => {
        setFocus('clip');
        setInspectorTab((was) => ({ ...was, clip: 'video' }));
      });
      return;
    }
    if (fxOnV1 && clip === clipForFx && V1_FX.includes(id)) return addV1Fx(id);
    if (!clip) return setEditNote(`${CLIP_FX.find((f) => f.id === id)?.label ?? 'This'} goes on a clip of V2 or above: put the playhead over one, or pick it.`);
    if (videoTracks?.locked?.includes(insertTrack(clip))) return setEditNote(`V${insertTrack(clip)} is locked.`);
    const def = CLIP_FX.find((f) => f.id === id)!;
    const next = withClipFx(clip, id, insertLimit);
    if (next) insertLane.updateClip(next);
    setMulti([]);
    insertLane.pick(clip.id);
    setFocus('clip');
    showPanel('inspector', true);
    setInspectorTab((was) => ({ ...was, clip: def.tab }));
    setClipFocus((was) => ({ card: def.card, n: (was?.n ?? 0) + 1 }));
  };
  const previewClipFx = (id: ClipFxId | null) => {
    const next = id && clipForFx && !fxOnV1 ? withClipFx(clipForFx, id, insertLimit) : null;
    showLibPreview(next && id !== 'stabilise' && id !== 'ramp' ? { label: CLIP_FX.find((f) => f.id === id)!.label, inserts: inserts.map((c) => (c.id === next.id ? next : c)) } : null);
  };
  // MotionCaption's templates are sized by the picture's width: they need its shape.
  const pictureShape = () => (framed ? framed.width / framed.height : videoSize ? videoSize.width / videoSize.height : aspect || 16 / 9);
  /** What the frame shows, for finding which picture a thing is in. */
  const onScreen = (): OnScreen => ({
    clips: inserts,
    limit: insertLimit,
    tracks: videoTracks,
    v1: { source: { url: lightUrl ?? video.url }, size: videoSize, moment: (t) => v1SourceAt(runs, v1SourceTime(v1.fx, t).t), frame, move: v1, keys: v1Keys, off: v1Off },
    aspect: pictureShape(),
  });
  /** The playhead, held inside a text's time. */
  const heldIn = (t: { start: number; end: number }) => Math.min(t.end - 0.001, Math.max(t.start, clock.getLiveTime?.() ?? clock.currentTime));
  /** The picked clip's masks: which is being changed, and its own picture's size (their paths are in shares of it). */
  const maskClip = insertLane.picked && insertLane.picked.still !== 'blur' ? insertLane.picked : null;
  const [maskSize, setMaskSize] = useState<{ file: File; width: number; height: number } | null>(null);
  useEffect(() => {
    const file = maskClip?.file;
    if (!file) return;
    let gone = false;
    void pictureSize(file).then((size) => !gone && size && setMaskSize({ file, ...size }));
    return () => {
      gone = true;
    };
  }, [maskClip?.file]);
  /** Whose masks the picture shows to change: the picked clip's, or those of V1's stretch at the playhead. */
  const v1Whole = { start: 0, end: length };
  const v1Cut = Boolean(v1PieceNow && (v1PieceNow.start > 0.01 || v1PieceNow.end < length - 0.01));
  const v1Masked = maskStretch(v1.fx, v1Cut && v1Scope === 'piece' ? v1PieceNow! : v1Whole, clock.currentTime);
  const maskOwner = shown === 'main' ? 'v1' : (maskClip?.id ?? '');
  const maskOn = maskOwner && maskAt?.clip === maskOwner ? maskAt : null;
  const setV1Masks = (at: { start: number; end: number; from: number }, masks: PathMask[] | undefined) =>
    onMainTransformChange?.({ ...v1Now.current.v1, fx: setV1Fx(cleanV1Fx(v1Now.current.v1.fx), at, { masks, masksFrom: masks && at.from }) }, v1Now.current.keys);
  /** Fix the picture: V1's video at the playhead, or what was already made of it there, and the new video put in its place. */
  const fixing = useFixing();
  const cleaned = inserts.find((c) => insertTrack(c) === V1_TRACK && !c.still && !c.freeze && !c.ramp && insertSpeed(c) === 1 && clock.currentTime >= c.start && clock.currentTime < videoInsertEnd(c, insertLimit)) ?? null;
  const fixHost: FixHost = {
    name: cleaned?.file.name ?? video.name,
    file: async () => cleaned?.file ?? (await videoFile?.()) ?? null,
    piece: cleaned ? { start: cleaned.start, end: videoInsertEnd(cleaned, insertLimit) } : v1PieceNow ? { start: v1PieceNow.start, end: v1PieceNow.end } : null,
    whole: Boolean(cleaned),
    time: () => clock.getLiveTime?.() ?? clock.currentTime,
    moment: (t) => (cleaned ? t - cleaned.start + insertFrom(cleaned) : v1SourceAt(runs, t)),
    size: videoSize ?? null,
    fps: timecodeFps(),
    picture: insertLane.picked?.still === 'image' ? { id: insertLane.picked.id, file: insertLane.picked.file } : null,
    onPicture: (id, file) => fixNow.current.change(fixNow.current.inserts.map((c) => (c.id === id ? { ...c, file, rendered: undefined } : c))),
    picking: pickThing?.id === 'fix',
    pick: (hint, done) => {
      if (clock.isPlaying) onTogglePlay();
      showProgram();
      setPickThing({ id: 'fix', hint, done });
    },
    leavePick: () => setPickThing(null),
    boxOn: (box, span, t) => {
      if (!cleaned) return v1MaskJob(onScreen(), { ...span, from: span.start }, box, t)?.box ?? null;
      const size = videoSize;
      if (!size) return null;
      const lay = layClip(size, pictureShape(), transformAt(clipTransform(cleaned), cleaned.keys, t - keyBase(cleaned)));
      return { ...onPicture(lay, pictureShape(), box.x, box.y), w: (box.w * pictureShape()) / lay.w, h: box.h / lay.h };
    },
    own: (span) => [
      ...v1OwnOn(v1.fx, span),
      ...(looks.some((l) => (l.only || l.fx?.blur) && l.end > span.start && l.start < span.end) ? ['a look on the person or on what is behind them'] : []),
      ...(v1Placed.some((f) => f.end > span.start && f.start < span.end) ? ['a fade'] : []),
    ],
    noise: (t) => (cleaned ? undefined : (noiseAt(looks, t) ?? undefined)),
    onMade: (file, from, length) => {
      const { inserts: list, change, runs: now, lies } = fixNow.current;
      if (cleaned) {
        const was = list.find((c) => c.id === cleaned.id);
        // It may have been moved or trimmed meanwhile: what of its file it still shows, and has been made anew, stays where it plays.
        const shown = was ? insertFrom(was) : 0;
        const a = Math.max(from, shown);
        const b = was ? Math.min(from + length, shown + insertLength(was)) : 0;
        if (!was || b - a < MIN_RUN) {
          void keepInBin(file);
          return null;
        }
        const start = was.start + a - shown;
        const part = a - from > 0.001 || b - a < length - 0.02;
        change(list.map((c) => (c.id === was.id ? { ...c, file, duration: length, from: part ? a - from : undefined, length: part ? b - a : undefined, start, rendered: undefined } : c)));
        return { start, end: start + b - a };
      }
      // Minutes have gone by: V1 may have been cut or moved meanwhile.
      const places = videoSize ? placesOf(now, from, from + length) : [];
      if (!places.length || !videoSize) {
        void keepInBin(file);
        return null;
      }
      change([
        ...list,
        ...places.map((at) => {
          const { transform, keys } = lies(videoSize, at.start, at.start + at.length);
          const plain = !keys && transform.zoom === 1 && !transform.x && !transform.y && !transform.rotation;
          return {
            id: crypto.randomUUID(), file, start: at.start, duration: length, track: V1_TRACK,
            ...((at.from > 0.001 || at.length < length - 0.02) && { from: at.from, length: at.length }),
            // A clip's keyframes count from where its file would begin.
            ...(!plain && { transform: { ...DEFAULT_TRANSFORM, ...transform } }), ...(keys && { keys: shiftKeys(keys, at.from) ?? undefined }),
          };
        }),
      ]);
      return { start: places[0].start, end: places[places.length - 1].start + places[places.length - 1].length };
    },
  };
  // What is made comes minutes later: it goes among the clips as they are then.
  const v1Lies = (size: { width: number; height: number }, start: number, end: number) => asV1Lies(size, frame, pictureShape(), (t) => transformAt(v1, v1Keys, t), start, end);
  const fixNow = useRef({ inserts, runs, lies: v1Lies, change: (_: VideoInsert[]) => {} });
  fixNow.current = { inserts, runs, lies: v1Lies, change: (clips) => onInsertsChange(clips, insertLimit, undefined, { linked: true }) };
  const keptChoices = (m: PathMask) => (m.follow ? { size: m.follow.size, turn: m.follow.turn, smooth: m.follow.smooth, flat: m.follow.flat } : {});
  const maskShape = maskClip && maskSize?.file === maskClip.file ? maskSize : null;
  /** A mask stuck to a thing in its own picture: the clip's, or V1's. */
  const stickMaskTo = (id: string) => {
    if (clock.isPlaying) onTogglePlay();
    if (maskOwner === 'v1') {
      const at = heldIn(v1Masked);
      if (Math.abs(at - clock.currentTime) > 0.002) onSeek(at);
      const stretch = { start: v1Masked.start, end: v1Masked.end, from: v1Masked.from };
      return setPickThing({
        id,
        done: (box) => {
          const job = v1MaskJob(onScreen(), stretch, box, at);
          if (!job) return follower.say(id, 'There is no video there to follow.');
          follower.run(id, job, (follow) => {
            // On V1 as it is once the thing is found.
            const now = maskStretch(v1Now.current.v1.fx, stretch, at);
            if (now.masks) setV1Masks(now, now.masks.map((m) => (m.id === id ? stickMask(m, { ...follow, ...keptChoices(m) }, job.at) : m)));
          });
        },
      });
    }
    if (!maskClip || !maskShape) return;
    const end = videoInsertEnd(maskClip, insertLimit);
    const t = Math.min(end - 0.001, Math.max(maskClip.start, clock.getLiveTime?.() ?? clock.currentTime));
    if (Math.abs(t - clock.currentTime) > 0.002) onSeek(t);
    setPickThing({
      id,
      done: (box) => {
        const clip = insertLane.picked;
        if (!clip) return;
        void maskJob(clip, insertLimit, pictureShape(), box, t).then((job) => {
          if (!job) return follower.say(id, 'This clip’s picture does not move: there is nothing to follow.');
          follower.run(id, job, (follow) => {
            // On the clip as it is once the thing is found.
            const now = insertsNow.current.find((c) => c.id === clip.id);
            if (!now) return;
            insertLane.updateClip({ ...now, masks: cleanMasks(now.masks)?.map((m) => (m.id === id ? stickMask(m, { ...follow, ...keptChoices(m) }, job.at) : m)) });
          });
        });
      },
    });
  };
  /** Follow a thing: the picked clip's keyframes keep it on a thing in the picture under it. */
  const stickClip = (what: { size: boolean; turn: boolean }) => {
    const clip = insertLane.picked;
    if (!clip) return;
    if (clock.isPlaying) onTogglePlay();
    const end = videoInsertEnd(clip, insertLimit);
    const t = Math.min(end - 0.001, Math.max(clip.start, clock.getLiveTime?.() ?? clock.currentTime));
    if (Math.abs(t - clock.currentTime) > 0.002) onSeek(t);
    setPickThing({
      id: clip.id,
      done: (box) =>
        void pictureUnder(onScreen(), box, t, clip.id).then((picture) => {
          if (!picture) return follower.say(clip.id, 'There is no video under the clip there to follow.');
          follower.run(clip.id, { ...onClock(picture, clip.start), start: 0, end: end - clip.start, at: t - clip.start, box }, (follow) => {
            const now = insertsNow.current.find((c) => c.id === clip.id);
            if (!now) return;
            const base = keyBase(now);
            const { x: _x, y: _y, zoom, rotation, ...rest } = now.keys ?? {};
            const at = transformAt(clipTransform(now), now.keys, t - base);
            const made = clipKeysOn({ ...follow, ...what }, at, clip.start - base);
            insertLane.updateClip({ ...now, keys: { ...rest, ...(!what.size && zoom && { zoom }), ...(!what.turn && rotation && { rotation }), ...made } });
          });
        }),
    });
  };
  /** A colour window kept on what is inside it at the playhead. */
  const trackWindow = (whole: VideoLook) => {
    const look = workOf(whole);
    const node = nodeIn(whole).id;
    if (!look.window) return;
    if (clock.isPlaying) onTogglePlay();
    const t = heldIn(look);
    const here = windowAt(look.window, t - look.start);
    const box = { x: here.x, y: here.y, w: Math.min(0.6, Math.max(0.04, look.window.w)), h: Math.min(0.6, Math.max(0.04, look.window.h)) };
    void pictureUnder(onScreen(), box, t).then((picture) => {
      if (!picture) return follower.say(look.id, 'There is no video there to follow.');
      follower.run(look.id, { ...onClock(picture, look.start), start: 0, end: look.end - look.start, at: t - look.start, box }, (follow) =>
        changeWork(look.id, (l) => (l.window ? { ...l, window: { ...l.window, points: windowPointsOn(follow, here) } } : l), node)
      );
    });
  };
  const maskDesk: MaskDesk = {
    picked: maskOn?.mask ?? null,
    onPick: (mask) => maskOwner && setMaskAt({ clip: maskOwner, mask, pen: false }),
    pen: Boolean(maskOn?.pen),
    onPen: (pen) => {
      if (pen && clock.isPlaying) onTogglePlay();
      if (maskOwner) setMaskAt({ clip: maskOwner, mask: null, pen });
    },
    follower,
    sticking: pickThing?.id ?? null,
    onStick: stickMaskTo,
    onStickLeave: () => setPickThing(null),
  };
  /** Stick to a thing: the box is drawn on a still picture, inside the text's time. */
  const stickPicked = (item: TextItem, way?: SceneWay) => {
    if (clock.isPlaying) onTogglePlay();
    const t = heldIn(item);
    if (Math.abs(t - clock.currentTime) > 0.002) onSeek(t);
    setPickThing({
      id: item.id,
      ...(way && { hint: way === 'lie' ? 'Drag a box on the floor or the wall, where the text should lie' : 'Drag a box where the text should stand' }),
      done: (box) => {
        const now = textsRef.current.find((x) => x.id === item.id);
        if (!now) return;
        const at = heldIn(now);
        void pictureUnder(onScreen(), box, at).then((picture) => {
          if (!picture) return follower.say(item.id, 'There is no video there to follow.');
          follower.run(item.id, { ...onClock(picture, now.start), start: 0, end: now.end - now.start, at: at - now.start, box, ...(way && { scene: way }) }, (follow) => {
            // Found seconds later: on the text as it is then.
            const after = textsRef.current.find((x) => x.id === item.id);
            if (after && way) {
              // At the middle of the place drawn, unless keyframes of its own say where it goes.
              const here = (x: TextItem) => (x.keys?.x || x.keys?.y ? x : { ...stickText(x, undefined, heldIn(x)), x: box.x, y: box.y });
              onTextsChange(textsRef.current.map((x) => (x.id === item.id ? stickText(here(x), { ...follow, from: follow.from - (x.start - now.start) }, at) : x)));
            } else if (after) onTextsChange(textsRef.current.map((x) => (x.id === item.id ? stickText(x, { ...follow, ...(x.follow && !x.follow.scene && { size: x.follow.size, turn: x.follow.turn, smooth: x.follow.smooth, hide: x.follow.hide, flat: x.follow.flat }), from: follow.from - (x.start - now.start) }, at) : x)));
          });
        });
      },
    });
  };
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
      lane === 'texts' ? !t.screen && !t.sub2 && !t.copy && !t.behind : lane === 'textsBehind' ? !t.screen && !t.sub2 && !t.copy && t.behind : lane === 'screenText' ? Boolean(t.screen) : lane.startsWith('copy:') ? Boolean(t.copy) && copyLaneOf(t.copy!) === lane.slice(5) : false;
    const textHere = textsRef.current.find((t) => onLane(t) && t.start <= time && time < t.end) ?? null;
    const captionHere = lane === 'captions' ? captions.findIndex((c) => c.start <= time && time < c.end) : -1;
    const name = (t: TextItem) => `“${(t.text || 'Empty').replace(/\n/g, ' / ')}”`;
    const none = (label: string) => ({ label, ok: false, el: row, apply: () => setEditNote(label) });
    if (kind === 'motion') {
      const label = presetById(id)?.name ?? id;
      if (textHere && pickedTextIds.size > 1 && pickedTextIds.has(textHere.id))
        return { label: `Add ${label} to ${textsPicked}`, ok: true, el: row, apply: () => onTextsChange(textsRef.current.map((t) => (pickedTextIds.has(t.id) ? withMotion(t, id) : t))) };
      if (textHere)
        return {
          label: `Add ${label} to ${name(textHere)}`,
          ok: true,
          el: row,
          apply: () => {
            onTextsChange(textsRef.current.map((t) => (t.id === textHere.id ? withMotion(t, id) : t)));
            setSelectedTextId(textHere.id);
            setFocus('text');
          },
        };
      // On one of several picked captions: all of them. On the track, between captions: every caption.
      if (captionHere >= 0 && pickedCaptions.length > 1 && pickedCaptions.includes(captionHere))
        return { label: `Add ${label} to ${captionsPicked}`, ok: true, el: row, apply: () => keepCaptionLook(motionOnCaptions(captionStyle, captions, pickedCaptions, id)) };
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
      if (lane === 'captions' && captions.length > 0) return { label: `Add ${label} to all ${captions.length} captions`, ok: true, el: row, apply: () => applyMotionToAll(id) };
      return none('Drop an effect on a text (T lanes) or a caption (ST1).');
    }
    if (kind === 'style') {
      const preset = CAPTION_PRESETS.find((p) => p.id === id);
      if (!preset) return none('');
      const next = { ...captionStyle, ...preset.style, shade: undefined };
      if (captionHere >= 0 && pickedCaptions.length > 1 && pickedCaptions.includes(captionHere))
        return { label: `${preset.label} on ${captionsPicked}`, ok: true, el: row, apply: () => keepCaptionLook(lookOnCaptions(captionStyle, next, captions, pickedCaptions)) };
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
    if (kind === 'join') {
      const made = joinById(id);
      if (!made) return none('');
      const track = Number.isFinite(vTrack) && vTrack >= 2 ? vTrack : undefined;
      if (track)
        return {
          label: `On the cut nearest ${formatTimecode(time)} on V${track}`,
          ok: true,
          el: row,
          apply: () => {
            if (!insertLane.joinAt({ made }, time, track)) setEditNote('Drop a transition on a cut between two clips (within a second of it).');
            else setFocus('clip');
          },
        };
      const at = [...v1CutTimes].sort((a, b) => Math.abs(a - time) - Math.abs(b - time))[0];
      if (at === undefined || Math.abs(at - time) > 1 || !onCutFxChange) return none('Drop it on a cut, of V1 or between two clips (within a second of it).');
      return { label: `On the V1 cut at ${formatTimecode(at)}`, ok: true, el: row, apply: () => onCutFxChange(setCutJoin(cutFx, at, { made })) };
    }
    if (kind === 'cutfx') {
      const cuts = v1CutTimes;
      const at = [...cuts].sort((a, b) => Math.abs(a - time) - Math.abs(b - time))[0];
      if (at === undefined || Math.abs(at - time) > 1 || !onCutFxChange) return none('Drop it on a cut of V1 (within a second of it).');
      return { label: `On the V1 cut at ${formatTimecode(at)}`, ok: true, el: row, apply: () => onCutFxChange(setCutFx(cutFx, at, id as CutFxKind)) };
    }
    if (kind === 'clipfx') {
      const fx = CLIP_FX.find((f) => f.id === id);
      if (!fx) return none('');
      if (fx.id === 'blur') return { label: `A blur box at ${formatTimecode(clock.currentTime)}`, ok: true, el: row, apply: () => addClipFx('blur') };
      const on = inserts.find((c) => insertTrack(c) === vTrack && c.start <= time && time < videoInsertEnd(c, insertLimit));
      if (on) return { label: `${fx.label} on ${on.file.name}`, ok: true, el: row, apply: () => addClipFx(fx.id, on) };
      // On V1's own row, or anywhere without a clip under it: the video itself.
      if (V1_FX.includes(fx.id) && onMainTransformChange && !v1Off && time < length) return { label: `${fx.label} on V1 at ${formatTimecode(time)}`, ok: true, el: row, apply: () => addV1Fx(fx.id, time) };
      return none('Drop it on a clip of V2 or above.');
    }
    if (kind === 'icon') {
      const [iconId, look] = id.split(':');
      const found = icons?.find((i) => i.id === iconId);
      if (!found) return none('');
      const icon = libraryIcon(found, look === 'filled' ? 'filled' : 'line');
      const beside = textHere && !textHere.icon && !textHere.comp && !textHere.lottie && textHere.title === 'none' && textHere.text.trim() ? textHere : null;
      return beside
        ? { label: `${icon.name} beside ${name(beside)}`, ok: true, el: row, apply: () => addIcon(icon, time, beside) }
        : { label: `${icon.name} at ${formatTimecode(time)}`, ok: true, el: row, apply: () => addIcon(icon, time) };
    }
    if (kind === 'textcard') {
      const title = textCard(id);
      if (!title) return none('');
      return {
        label: `${title.label} at ${formatTimecode(time)}`,
        ok: true,
        el: row,
        apply: () => addTextCard(title.make, time),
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
    if (base) return showLibPreview({ label, motionText: { ...withMotion(base, id), id: 'library-preview-motion', start: 0, end: Math.max(1.6, base.end - base.start) }, hideText: base.id });
    const words = cues[picked]?.text ?? cues.find((c) => c.start <= clock.currentTime && clock.currentTime < c.end)?.text ?? cues.find((c) => c.start >= clock.currentTime)?.text ?? 'Motion';
    showLibPreview({
      label,
      motionText: { ...newTextItem(0, 10, 'library-preview-motion'), text: words, effect: 'plain', color: '#ffffff', size: 6, x: 0.5, y: 0.86, start: 0, end: 2.4, animIn: 'none', animOut: 'none', loop: 'none', preset: id },
    });
  };
  /** A transition pointed at: the cut nearest the playhead plays with it, a second either side, over and over. */
  /** V1's cut nearest the playhead and how far it is, or none. */
  const nearV1Cut = () => {
    const at = [...v1CutTimes].sort((a, b) => Math.abs(a - clock.currentTime) - Math.abs(b - clock.currentTime))[0];
    return at === undefined ? null : { at, far: Math.abs(at - clock.currentTime) };
  };
  /** Whether a transition of both pictures goes between two clips rather than on V1: their cut is the nearer one. */
  const joinOnClips = () => {
    const clips = insertLane.cutDistance();
    const own = onCutFxChange ? nearV1Cut() : null;
    return clips !== null && (!own || own.far > 1 || clips <= own.far);
  };
  const addJoin = (join: Join, every: boolean) => {
    if (every && onCutFxChange) {
      if (!v1CutTimes.length) return setEditNote('V1 has no cuts yet: cut it with the Blade, or Scene detect (⋯) to cut it at every shot change.');
      onCutFxChange(v1CutTimes.reduce((list, at) => setCutJoin(list, at, join), cutFx));
      return setEditNote(`${join.made.name} on all ${v1CutTimes.length} V1 cuts.`);
    }
    if (joinOnClips()) {
      if (insertLane.joinAt(join)) setFocus('clip');
      return;
    }
    if (!onCutFxChange) return;
    const near = nearV1Cut();
    // With no cut within a second, on the playhead itself (a shot change V1 is not cut at).
    const at = near && near.far <= 1 ? near.at : clock.currentTime;
    onCutFxChange(setCutJoin(cutFx, at, join));
    setEditNote(near && near.far <= 1 ? '' : `Put at the playhead (${formatTimecode(at)}): no cut within a second of it.`);
  };
  const previewTransition = (p: { kind: TransitionKind; label: string } | { cutFx: CutFxKind; label: string } | { join: Join; label: string } | null) => {
    if (!p) return showLibPreview(null);
    if ('join' in p) {
      if (joinOnClips()) {
        const made = insertLane.joinPreview(p.join);
        if (made) showLibPreview({ label: p.label, inserts: made.clips, plays: made.at });
        return;
      }
      const near = nearV1Cut();
      if (near && near.far <= 1.5) showLibPreview({ label: p.label, cutFx: setCutJoin(cutFx, near.at, p.join), plays: near.at });
      return;
    }
    if ('kind' in p) {
      const made = insertLane.transitionPreview(p.kind);
      if (made) showLibPreview({ label: p.label, inserts: made.clips, plays: made.at });
      return;
    }
    const cuts = v1CutTimes;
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
        quietly(() => playRef.current.seek(back));
      }
      return;
    }
    if (previewBack.current === null) previewBack.current = playRef.current.at;
    const run = () => {
      quietly(() => playRef.current.seek(Math.max(0, playsAt - 0.8)));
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
  };
  /** A card of the Texts page at `at`: a text goes below the ones already shown then, not on top of them; a Lottie keeps its place. */
  const addTextCard = (make: MakeText, at = clock.currentTime) => {
    const made = make(at, length, pictureShape());
    addTitle(() => (made.lottie ? made : { ...made, y: freeTextRow(textsRef.current, made.start, made.end) }));
  };
  /** An icon on the picture at `at`, on its own; or beside a text, as a shape that comes in with it. */
  const addIcon = (icon: TextIcon, at: number, beside: TextItem | null = null) => {
    if (beside) {
      const deco = [...(beside.shade?.deco ?? []), iconDeco(icon, beside.color)].slice(0, 8);
      onTextsChange(textsRef.current.map((t) => (t.id === beside.id ? { ...t, shade: { ...t.shade, deco } } : t)));
      setSelectedTextId(beside.id);
      setInspectorTab((was) => ({ ...was, text: 'style' }));
      // Its rows open in Decoration, as a click on it in the Viewer does.
      pickTextPart(beside.id, `deco:${deco.length - 1}`);
    } else {
      const made = newIconItem(icon, at, length, textsRef.current);
      onTextsChange([...textsRef.current, made].sort((a, b) => a.start - b.start));
      setSelectedTextId(made.id);
    }
    setFocus('text');
  };
  /** The text an icon can go beside: a picked plain one with words of its own. */
  const besideText = shown === 'text' && pickedText && !pickedText.icon && !pickedText.comp && !pickedText.lottie && pickedText.title === 'none' && pickedText.text.trim() ? pickedText : null;
  const previewIcon = (icon: TextIcon | null) => {
    if (!icon) return showLibPreview(null);
    const at = clock.currentTime;
    showLibPreview({ label: icon.name, text: { ...newIconItem(icon, at, length, textsRef.current), id: 'library-preview', start: at - 1, end: at + 2 } });
  };
  /** The user's end slide on this timeline; none inside a nested one, or with no video of the project's own. */
  const endSlideDesk: EndSlideDesk | null = whole && videoFile ? { project: whole.project, video: videoFile, aspect: pictureShape, apply: whole.apply, onSeek } : null;
  /** A kind's page; with `extra`, only its tiles: those a search finds, or those in Favourites or Recently used. */
  const libraryPage = (id: PanelId, extra?: { query?: string; only?: string[]; sectioned?: boolean }): React.ReactNode => {
    switch (id) {
      case 'media':
      case 'audio':
        return (
          <>
          {id === 'media' && !extra?.query && endSlideDesk && <EndSlidePanel key={endSlideDesk.project.id} desk={endSlideDesk} />}
          <MediaBin
            optimize={pool}
            project={projectId ?? projectName ?? 'project'}
            items={media}
            onChange={(items) => onMediaChange?.(items)}
            onAdd={addToMedia}
            onOriginal={()=>{setSource(null);setAngles(false);useDual(true)}}
            onRelink={(pairs) => {
              // The file may have been minutes on its way: the timeline as it is now.
              if (closed.current) throw new Error('Video edit was closed before the file was ready. Relink it again.');
              relinked.current(pairs);
            }}
            inserts={inserts}
            source={{ name: video.name, duration: duration || total, thumb: thumbs[Math.min(1, thumbs.length - 1)]?.src ?? null, size: videoSize }}
            onAppend={(item) => setAppendQueue(queue => [...queue, item])}
            onAddAudio={(file) => dubActions.current?.addAudio(file)}
            onAddVideo={(file, sub) => void insertLane.importFiles([file], clock.currentTime, undefined, [sub ?? null])}
            onOpen={(item) => {
              setAngles(false);setSource(item);
              if (item.sub) setSourceMarks((all) => (all[item.id] ? all : { ...all, [item.id]: { in: item.sub!.from, out: item.sub!.to } }));
              focusSource();
              setFrameOpen(false);
            }}
            only={id === 'audio' ? 'audio' : undefined}
            query={extra?.query}
            onAddMade={(kind) => {
              void insertLane.addMade(kind).then(() => setFocus('clip'));
            }}
          />
          </>
        );
      case 'transitions':
        return (
          <TransitionsPage
            onPreview={previewTransition}
            note={insertLane.status}
            onAdd={(kind) => {
              if (insertLane.transitionAtPlayhead(kind)) setFocus('clip');
            }}
            onJoin={addJoin}
            query={extra?.query}
            kind={librarySub.transitions}
            onOnly={(k) => setLibrarySub((was) => ({ ...was, transitions: k }))}
            cutFx={cutFx}
            v1Cuts={v1CutTimes}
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
          />
        );
      case 'clipfx':
        return <ClipFxPage kind={extra ? null : librarySub.clipfx} onOnly={(k) => setLibrarySub((was) => ({ ...was, clipfx: k }))} target={fxOnV1 ? (v1Scope === 'whole' || (trimNow.splits ?? []).length === 0 ? 'V1, the video' : 'this V1 piece') : (clipForFx?.file.name ?? null)} onV1={fxOnV1} onAdd={(fx) => addClipFx(fx)} onPreview={previewClipFx} query={extra?.query} />;
      case 'mix':
        return <SoundPanel {...soundProps} />;
      case 'sfx':
        return (
          <SoundEffectsPage
            onAdd={(file) => void dubActions.current?.placeSound(file, clock.getLiveTime?.() ?? clock.currentTime, 'Sound effects')}
            made={media.filter((m) => m.made === 'sound').map((m) => ({ id: m.id, name: mediaName(m).replace(/\.[^.]+$/, ''), file: m.file }))}
            onMade={(file) => {
              void readMedia(file, 'audio')
                .catch(() => null)
                .then((read) => addToMedia([{ id: crypto.randomUUID(), file, kind: 'audio', duration: read?.duration ?? 0, thumb: null, made: 'sound' }]));
            }}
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
            caption={motionCaption ? { label: captionsPicked, motion: motionCaption.motion ?? '' } : null}
            text={pickedText ? { label: textsPicked, presets: motionIdsOf(pickedText) } : null}
            onApply={applyMotion}
            kind={extra?.sectioned ? 'all' : extra ? undefined : kind === 'Recent' ? 'recent' : kind === 'Mine' ? 'mine' : (kind ?? 'all')}
            onApplyTune={applyTune}
            onPreview={previewMotion}
            onOnly={extra ? undefined : (k) => setLibrarySub((was) => ({ ...was, motion: k }))}
            // The Library's search is the one search: the page's own Find goes.
            query={extra ? extra.query : ''}
            only={extra?.only}
          />
        );
      }
      case 'text':
        return <TextsPage onAdd={addTextCard} onPreview={previewTitle} kind={extra ? null : librarySub.text} onOnly={extra ? undefined : (k) => setLibrarySub((was) => ({ ...was, text: k }))} query={extra?.query} playhead={clock.currentTime} />;
      case 'icons':
        return <IconsPage query={extra ? extra.query ?? '' : ''} few={Boolean(extra) && searchKind !== 'icons'} beside={besideText ? besideText.text.replace(/\n/g, ' / ') : null} onAdd={(icon, beside) => addIcon(icon, clock.currentTime, beside ? besideText : null)} onPreview={previewIcon} />;
      case 'titles':
        return <TitlesPanel onAdd={addTitle} onPreview={previewTitle} onOnly={extra ? undefined : (g) => setLibrarySub((was) => ({ ...was, titles: g }))} group={extra?.sectioned ? 'All' : extra ? undefined : (librarySub.titles ?? 'All')} query={extra ? extra.query : ''} only={extra?.only} />;
      case 'style':
        return (
          <>
          {!extra && (
            <AddsTo
              target={shown === 'caption' && cues[picked] ? captionsPicked : cues.length ? `all ${cues.length} captions` : 'every caption'}
              none=""
              hint={shown !== 'caption' && cues.length > 0 ? 'Pick one caption, or several, to change only those' : undefined}
            />
          )}
          <StylePanel
            part="looks"
            style={shown === 'caption' && cues[picked] && !everyCaption ? styleForCue(captionStyle, cues[picked].look) : captionStyle}
            onChange={(next) => {
              if (pickedCaptions.length > 1) return keepCaptionLook(lookOnCaptions(captionStyle, next, captions, pickedCaptions));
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
    const labelOf = (id: PanelId) => (id === 'motion' ? 'Text animations' : id === 'clipfx' ? 'Clip effects' : id === 'style' ? 'Caption styles' : sectionOf(id).pages.find((p) => p.id === id)?.label ?? id);
    return (
      <>
        {searchKind && (
          <button type="button" onClick={() => setSearchKind(null)} className="self-start h-7 px-2 -ml-1 rounded-md flex items-center gap-1.5 text-[11.5px] text-slate-300 hover:text-white hover:bg-white/5 cursor-default">
            <ArrowLeft className="w-3.5 h-3.5" /> Everything found
          </button>
        )}
        {kinds.length === 0 && <p className="text-[12px] text-slate-500">Nothing in the Library is called “{libraryQuery.trim()}”.</p>}
        {!searchKind && (
          <SeenFind
            query={libraryQuery}
            main={videoFile}
            mainName={video.name}
            onTimeline={(t) => (runs ? timelineAt(runs, t) : t)}
            media={media}
            onMain={(t) => {
              setSource(null);
              setViewer('program');
              onSeek(t);
            }}
            onMedia={(item, moment) => {
              setAngles(false);
              setSource(item);
              // The stretch that shows it is marked, ready to be put on the timeline.
              if (item.kind === 'video') setSourceMarks((all) => ({ ...all, [item.id]: { in: moment.start, out: Math.min(item.duration, moment.end) } }));
              setSourceAt((was) => ({ t: moment.t, n: (was?.n ?? 0) + 1 }));
              focusSource();
              setFrameOpen(false);
            }}
          />
        )}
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
                {libraryPage('text', { query: libraryWords })}
              </div>
            ) : (
              libraryPage(id, { query: libraryWords })
            )}
          </section>
        ))}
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
        <span className="text-[11px] text-slate-400 tabular-nums truncate">{onlyFast ? `${fast} of ${cues.length}` : `${cues.length} caption${cues.length === 1 ? '' : 's'}`}</span>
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
  const scriptPanel = (
    <ScriptPanel
      lines={script?.lines ?? NO_SCRIPT}
      voice={scriptVoice}
      language={script?.language}
      dubbed={Boolean(script?.dubbed)}
      trim={trimNow}
      length={length}
      leadIn={leadIn}
      clock={clock}
      onSeek={onSeek}
      onTogglePlay={onTogglePlay}
      onTrim={saveTrim}
      onNote={setEditNote}
      onPicked={unpick}
      timing={wordTiming}
      keys={scriptKeys}
    />
  );
  const suggestPanel = (
    <>
      <div className="vphead h-7 shrink-0 flex items-center gap-1.5 pl-2.5 pr-1 bg-slate-950/60 border-b border-black min-w-0">
        <span className="text-[11px] text-slate-400 tabular-nums truncate">{suggestRows.length ? `${suggestRows.length} suggested` : 'Nothing suggested yet'}</span>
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
            <div className="flex flex-wrap items-center gap-2 min-w-0">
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
              {/* Only what was accepted, while others still wait: pictures cost, so the rest are not made with them. */}
              {director.acceptedCount > 0 && toMake > director.acceptedCount && (
                <button
                  type="button"
                  onClick={director.generateAccepted}
                  title="Makes only the pictures you accepted; the other suggestions stay as they are"
                  className="h-7 px-3 rounded-md bg-slate-800 hover:bg-slate-700 text-[12px] font-semibold text-white cursor-default"
                >
                  Make {director.acceptedCount} accepted
                </button>
              )}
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
  const screenPanel = copyPage ? (
    <>
      <CopyGraphicPanel
        copy={copyG}
        refTime={() => (refItem ? refTime.current : clock.currentTime)}
        onOpenInMotion={(id) => openInMotion.current(id)}
        source={{
          value: refItem ? refKey : '',
          onChange: setRefKey,
          options: [{ value: '', label: 'This video' }, ...refVideos.map((m) => ({ value: mediaKey(m.file), label: m.file.name }))],
        }}
      >
        <div className="flex items-center justify-between gap-2 min-h-[26px] text-[11px] text-slate-400" title="What the subtitles do where the animation lies over them. The .srt is never changed">
          <span className="whitespace-nowrap">SRT under it</span>
          <Segmented<CaptionsUnder> value={captionsUnder} options={CAPTIONS_UNDER} onChange={setCaptionsUnder} label="Subtitles under the animation" />
        </div>
      </CopyGraphicPanel>
    </>
  ) : (
    <>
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

  const [draftMotion,setDraftMotion]=useState<TextItem|null>(null)
  const motionItem=texts.find(x=>x.id===motionId)??draftMotion
  /** The video as it lies behind a title made in Motion: round the title's own picture, in shares of it. */
  const motionBackdrop = (item: TextItem): Backdrop | undefined => {
    if (!videoSize || !item.comp || v1Off) return undefined;
    const pic = framed ?? videoSize;
    const fit = Math.min(pic.width / item.comp.w, pic.height / item.comp.h);
    const w = item.comp.w * fit;
    const h = item.comp.h * fit;
    const corner = framed ? cropOrigin(videoSize, framed, centreAt(frame, item.start)) : null;
    return {
      url: video.url,
      at: v1SourceAt(runs, item.start) ?? item.start,
      box: { left: -(item.x * pic.width - w / 2) / w, top: -(item.y * pic.height - h / 2) / h, width: pic.width / w, height: pic.height / h },
      ...(framed && corner ? { crop: { left: corner.left / videoSize.width, top: corner.top / videoSize.height, width: framed.width / videoSize.width, height: framed.height / videoSize.height } } : {}),
    };
  };
  /** A title made of layers, opened in Motion to change them. */
  const editInMotion = (id: string) => {
    if (clock.isPlaying) onTogglePlay();
    pickTextBar(id);
    setMotionId(id);
  };
  openInMotion.current = editInMotion;
  /** The motion editor on the picked title, or on a new 3D one at the playhead (kept once it is changed). */
  const openMotion = () => {
    if (clock.isPlaying) onTogglePlay();
    const at = pickedText ?? texts.find((x) => x.comp && x.start <= clock.currentTime && x.end > clock.currentTime);
    if (at?.comp) return editInMotion(at.id);
    const made = newTextItem(Math.min(clock.currentTime, Math.max(0, length - 0.2)), length);
    const sub = at?.text.trim() || at?.sub || 'TITLE';
    // In the picture's own shape and over the whole of it, so what Motion shows is what the video gets.
    const shape = framed ?? videoSize ?? { width: 1920, height: 1080 };
    const long = 1920 / Math.max(shape.width, shape.height);
    const w = Math.round((shape.width * long) / 2) * 2;
    const h = Math.round((shape.height * long) / 2) * 2;
    const comp = buildPreset('studio-metal', { text: sub, duration: Math.max(0.2, made.end - made.start), w, h, size: Math.round(Math.min(w * 0.13, h * 0.2)) });
    if (!comp) return;
    const item: TextItem = { ...made, text: sub, sub, comp, x: 0.5, y: 0.5, animIn: 'none', animOut: 'none' };
    setDraftMotion(item);
    setMotionId(item.id);
  };
  /** V1's Smooth Cuts and the frames made for them; a cut being tried in the Library is made too. */
  const smoothCuts = useSmoothCuts(video.url, preview?.cutFx ?? cutFx, trimNow.removed ?? NO_SPANS, (t) => v1SourceAt(runs, v1SourceTime(v1.fx, t).t), `${v1CutKey}|${JSON.stringify(runs)}|${JSON.stringify(v1.fx ?? null)}`);
  const smoothStates = new Map(smoothCuts.map((c) => [c.fx.id, c.made]));
  /** V1's renders: what goes into one, the ones that are good now, and the clips that play them. */
  const v1Parts: V1Parts = { looks, fx: v1.fx, cutFx, source: (t) => v1SourceAt(runs, v1SourceTime(v1.fx, t).t) };
  const v1Good = v1Ready(v1.rendered, v1Parts);
  /** The render cache: what is heavy, made by itself while nothing is done here, and the ruler's line for it. */
  // A picture behind a green screen is megabytes of text: its end tells it apart.
  const partsKey = JSON.stringify([looks, v1.fx ?? null, cutFx, runs, video.url], (_, v) => (typeof v === 'string' && v.length > 300 ? v.length + v.slice(-40) : v));
  const heavyJobs = useMemo(
    () => cacheJobs(inserts, insertLimit, pieces, v1Parts, video.url, v1Good),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [inserts, insertLimit, pieces, partsKey, v1.rendered]
  );
  const cacheLine = useRenderCache({
    on: cacheOn && Boolean(videoFile),
    jobs: heavyJobs,
    time: () => clock.getLiveTime?.() ?? clock.currentTime,
    isPlaying: clock.isPlaying,
    busy: renders.now.length > 0 || exportOpen,
    make: async (job, making) => {
      if (job.clip) return makeClipRender(job.clip, making);
      const file = await videoFile?.();
      if (!file) return null;
      const { parts, runs: laid, v1: own } = v1Now.current;
      return makeV1Render(file, video.name, job.start, job.end, { ...parts, runs: laid ?? null, transform: own }, making);
    },
  });
  const cached = cacheLine.filter((s) => s.state === 'ready' && s.id.startsWith('v1|')).flatMap((s) => (cacheFiles.get(s.id) as V1Render | undefined) ?? []);
  const v1Play = cached.length ? [...v1Good, ...cached] : v1Good;
  const v1GoodKey = v1Play.map((r) => `${r.start}:${r.end}:${r.key}`).join('|');
  const v1Rendered = useMemo(() => {
    if (!v1Play.length) return null;
    const over: VideoInsert[] = v1Play.map((r) => ({ id: `v1r-${r.start}`, file: r.file, duration: r.end - r.start, start: r.start, track: 2, from: 0, length: r.end - r.start }));
    return { spans: v1Play.map(({ start, end }) => ({ start, end })), node: <VideoInsertPicture clips={over} limit={insertLimit} clock={clock} /> };
    // The clock is a new object every tick; its players read it themselves.
  }, [v1GoodKey, insertLimit, clock]);
  // A logo that keeps its own colour is drawn over the coloured picture; with no colour on the video every clip keeps its place.
  const ownColored = (looks.length > 0 || Boolean(preview?.look)) && (preview?.inserts ?? inserts).some((c) => c.ownColor);
  const v1Now = useRef({ v1, keys: v1Keys, change: onMainTransformChange, parts: v1Parts, runs });
  v1Now.current = { v1, keys: v1Keys, change: onMainTransformChange, parts: v1Parts, runs };
  const v1RenderId = (piece: VideoSpan) => `v1:${piece.start.toFixed(2)}-${piece.end.toFixed(2)}`;
  const same = (a: VideoSpan, b: VideoSpan) => Math.abs(a.start - b.start) < 0.02 && Math.abs(a.end - b.end) < 0.02;
  const v1StateOf = (piece: VideoSpan) => (v1Good.some((r) => same(r, piece)) ? 'ready' as const : (v1.rendered ?? []).some((r) => same(r, piece)) ? 'old' as const : 'none' as const);
  /** V1's renders with `next`'s place taken over by it; the ones that are out of date go too. */
  const keepV1 = (next: V1Render | null, gone?: VideoSpan) => {
    const { v1: was, keys, change, parts } = v1Now.current;
    const rest = v1Ready(was.rendered, parts).filter((r) => !(next && r.end > next.start + 0.01 && r.start < next.end - 0.01) && !(gone && same(r, gone)));
    const { rendered: _r, ...own } = was;
    change?.({ ...own, ...((next || rest.length > 0) && { rendered: [...rest, ...(next ? [next] : [])] }) }, keys);
  };
  const renderV1 = (piece: VideoSpan) =>
    renders.add(v1RenderId(piece), async (making) => {
      const file = await videoFile?.();
      if (!file) throw new Error('the video is not here');
      const { parts, runs: laid, v1: own } = v1Now.current;
      const made = await makeV1Render(file, video.name, piece.start, piece.end, { ...parts, runs: laid ?? null, transform: own }, making);
      const good = v1Ready([made], v1Now.current.parts).length > 0;
      if (good) keepV1(made);
      setEditNote(good ? 'V1 plays from its render here now. The MP4 is still made from the original.' : 'V1 was changed while it was rendered: render it again.');
    });
  v1RenderOps.current = {
    state: v1StateOf,
    share: (piece) => renderShare(v1RenderId(piece)),
    heavy: (piece) => v1Heavy(piece.start, piece.end, v1Parts),
    start: renderV1,
    stop: (piece) => renders.stop(v1RenderId(piece)),
    off: (piece) => keepV1(null, piece),
  };
  /** Clips and texts picked together (or the one clip) that would go on a timeline of their own. */
  const nestPicks = (clip?: VideoInsert | null) => {
    const together = !clip || groupIds.clips.has(clip.id);
    const clips = together && groupIds.clips.size + groupIds.texts.size > 1 ? groupIds.clips : new Set(clip ? [clip.id] : insertLane.picked && focus === 'clip' ? [insertLane.picked.id] : []);
    return { clips, texts: together && groupIds.clips.size + groupIds.texts.size > 1 ? groupIds.texts : new Set<string>() };
  };
  const nestSize = () => framed ?? videoSize ?? { width: 1920, height: 1080 };
  nestOps.current = {
    picked: (clip) => {
      const p = nestPicks(clip);
      return new Set([...p.clips, ...p.texts]);
    },
    open: (clip) => {
      if (!clip.nest || !timelines?.nests) return;
      if (clock.isPlaying) onTogglePlay();
      closeTrim();
      timelines.nests.onOpen(clip.id);
      onSeek(clip.start);
    },
    apart: (clip) => {
      if (videoTracks?.locked?.includes(insertTrack(clip))) return setEditNote(`V${insertTrack(clip)} is locked: unlock it first.`);
      setEditNote(timelines?.nests?.onApart(clip.id) ? 'Its clips and texts are back on this timeline, as they were inside.' : 'It could not be taken apart: its timeline is not in the project any more.');
    },
    make: (clip) => {
      const nests = timelines?.nests;
      if (!nests) return false;
      const picks = nestPicks(clip);
      const fields = nests.fields(picks.clips, picks.texts);
      if (!fields) {
        setEditNote('Pick the clips and texts to put on a timeline of their own first (Ctrl + click, or drag a box over them).');
        return true;
      }
      if (inserts.some((c) => picks.clips.has(c.id) && videoTracks?.locked?.includes(insertTrack(c)))) {
        setEditNote('One of them is on a locked track: unlock it first.');
        return true;
      }
      if (renders.now.some((r) => r.id === NESTING)) return true;
      const name = nests.freeName();
      setNesting(new Set([...picks.clips, ...picks.texts]));
      renders.add(NESTING, async (making) => {
        try {
          const made = await makeNest(fields, name, { size: nestSize(), fps: timecodeFps(), files: nests.files, load: nests.load }, making);
          // What was picked was changed meanwhile: what was done stays, and nothing is swapped under it.
          const now = nestsNow.current?.fields(picks.clips, picks.texts);
          if (!now || JSON.stringify(contentSpan(now)) !== JSON.stringify(contentSpan(fields)) || nestKey(now) !== made.key) return setEditNote('What was picked was changed while its timeline was being made. Make it again.');
          const read = await readMedia(made.file, 'video').catch(() => null);
          const clipId = crypto.randomUUID();
          nestsNow.current?.onNest({ name, clipId, clipIds: picks.clips, textIds: picks.texts }, { ...made, media: { id: crypto.randomUUID(), kind: 'video', duration: made.end - made.start, ...read, file: made.file, name } });
          setMulti([]);
          insertLane.pick(clipId);
          setFocus('clip');
          setEditNote(`“${name}” is one clip now, and in Media. Double-click it to open its timeline.`);
        } finally {
          setNesting(new Set());
        }
      });
      return true;
    },
  };
  const nestsNow = useRef(timelines?.nests);
  nestsNow.current = timelines?.nests;
  // A nested timeline that was changed: the clips here that play it are made again by themselves.
  const oldKey = (timelines?.nests?.old ?? []).map((o) => o.clip.id + o.clip.nest?.key.length).join(',');
  useEffect(() => {
    for (const { clip, name, fields } of nestsNow.current?.old ?? [])
      renders.add(clip.id, async (making) => {
        const nests = nestsNow.current;
        if (!nests || !insertsAll.current.some((c) => c.id === clip.id)) return;
        const made = await makeNest(fields, name, { size: nestSize(), fps: timecodeFps(), files: nests.files, load: nests.load }, making);
        const read = await readMedia(made.file, 'video').catch(() => null);
        nestsNow.current?.onAgain(clip.id, crypto.randomUUID(), { ...made, media: { id: '', kind: 'video', duration: made.end - made.start, ...read, file: made.file, name } });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oldKey]);
  /** The cut played over and over from the Cuts tab. */
  const [cutPlaying, setCutPlaying] = useState<string | null>(null);
  const playCut = (fx: CutFx | null) => {
    setCutPlaying(fx?.id ?? null);
    showLibPreview(fx ? { label: cutFxName(fx), cutFx, plays: fx.at } : null);
  };
  /** The right-click menu of a cut on V1. */
  const [cutMenu, setCutMenu] = useState<{ at: number; x: number; y: number } | null>(null);
  /** The top bar's ⋯: window layouts, panels on another display, and the cut list. */
  const [barMenu, setBarMenu] = useState<{ x: number; y: number } | null>(null);
  const saveLayout = (id: number) => {
    try {
      localStorage.setItem('dhvani.layout.' + id, JSON.stringify({ panels, page: panel, pageWidth, inspectorWidth, dual, pageOpen }));
      setEditNote(`Saved layout ${id}`);
    } catch {
      setEditNote('This computer did not keep the layout.');
    }
  };
  const recallLayout = (id: number) => {
    try {
      const layout = JSON.parse(localStorage.getItem('dhvani.layout.' + id) ?? 'null');
      if (!layout) return setEditNote(`Save layout ${id} first`);
      setPanels({ ...PANELS_START, ...layout.panels, library: layout.panels.library && layout.pageOpen !== false });
      // Layouts saved before the rail have no page: the one open stays.
      if (SECTIONS.some((s) => s.pages.some((p) => p.id === layout.page))) setPanel(layout.page);
      setPageWidth(layout.pageWidth);
      setInspectorWidth(layout.inspectorWidth);
      useDual(layout.dual);
    } catch {
      setEditNote('This computer did not keep the layout.');
    }
  };
  /** The Library and the Inspector: beside the picture, or as DaVinci's full height, down beside the timeline too. */
  const leftTool = (on: boolean) => `h-7 px-2 rounded-md text-[11px] flex items-center gap-1.5 cursor-default ${on ? 'bg-slate-700 text-white' : 'bg-slate-800 text-slate-200 hover:bg-slate-700'}`;
  /** A row of the viewer's ⋯ with a tick. */
  const viewerCheck = (on: boolean, Icon: React.ComponentType<{ className?: string }>, label: string, hint: string, run: () => void) => (
    <button type="button" role="menuitemcheckbox" aria-checked={on} onClick={() => { setMoreOpen(false); run(); }} title={hint} className="w-full h-8 px-2 rounded-md flex items-center gap-2 text-left text-slate-200 hover:bg-white/5 cursor-default">
      <Icon className="w-3.5 h-3.5 text-slate-400" />
      <span className="flex-1">{label}</span>
      <span className={`w-4 h-4 rounded grid place-items-center border ${on ? 'bg-violet-500 border-violet-500 text-white' : 'border-slate-600'}`}>{on && <Check className="w-3 h-3" />}</span>
    </button>
  );
  const libraryAside = (
            <aside
              aria-label="Library" data-pool={pageOpen&&panel==='media'&&!libraryQuery}
              className={`${PANEL} relative shrink-0 min-h-0 flex`}
              style={detachedLibrary.detached?{width:"100%",flex:1}:{ width: libraryShown }}
            >
              {leftPanel && (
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
              {/* The rail: always there, so every kind of work is one click away; a click on the lit one puts its panel away */}
              <nav aria-label="Panels" className="shrink-0 flex flex-col gap-px px-1 py-1 overflow-y-auto overflow-x-hidden [scrollbar-width:none] border-r border-black" style={{ width: railWidth }}>
                {SECTIONS.map(({ id, label, icon: Icon, hint }) => {
                  const on = leftOpen && section.id === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={on}
                      title={on ? `${label}: click again to put the panel away` : `${label}: ${hint}`}
                      onClick={() => openSection(id)}
                      className={`relative flex-[0_1_48px] min-h-[30px] rounded-md flex flex-col items-center justify-center gap-0.5 cursor-default outline-none focus-visible:ring-1 focus-visible:ring-slate-400 ${on ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.05]'}`}
                    >
                      <Icon className="w-[20px] h-[20px]" />
                      <span className="max-w-full px-0.5 truncate text-[10px] leading-none">{label}</span>
                      {id === 'chat' && !on && (chatDrafts.length > 0 || chat.state.busy) && (
                        <span className="absolute right-1.5 top-1 w-1.5 h-1.5 rounded-full bg-indigo-400" title={chat.state.busy ? 'Still working on what you said' : 'Changes in the Chat wait to be kept'} />
                      )}
                    </button>
                  );
                })}
                {/* Motion is a page of its own, not a panel: apart from them, under a line (user, 2026-12-22) */}
                <span aria-hidden="true" className="h-px mx-2 my-0.5 shrink-0 bg-white/10" />
                <button
                  type="button"
                  title={(pickedText ?? texts.find((x) => x.comp && x.start <= clock.currentTime && x.end > clock.currentTime))?.comp ? 'Motion: open this title to change its layers, keys and 3D' : 'Motion: make a 3D or animated title at the playhead'}
                  onClick={openMotion}
                  className="relative flex-[0_1_48px] min-h-[30px] rounded-md flex flex-col items-center justify-center gap-0.5 cursor-default outline-none focus-visible:ring-1 focus-visible:ring-slate-400 text-slate-400 hover:text-slate-100 hover:bg-white/[0.05]"
                >
                  <MotionIcon className="w-[20px] h-[20px]" />
                  <span className="max-w-full px-0.5 truncate text-[10px] leading-none">Motion</span>
                </button>
              </nav>
              {leftPanel && (
              <CrashGuard name={section.label} resetKey={pageNow}>
              <div className="flex-1 min-w-0 min-h-0 flex flex-col">
              <div className="vphead h-7 shrink-0 flex items-center gap-2 pl-2.5 pr-1 bg-slate-950/60 border-b border-black min-w-0">
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-300 truncate">{section.label}</span>
                <span className="flex-1" />
                {panels.script && script?.dubbed && (
                  <span role="group" aria-label="Cut by" className="shrink-0 flex p-px gap-px rounded-[5px] bg-[#0b0c0e] border border-[#2a2c31]">
                    {(['original', 'dub'] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        aria-pressed={scriptVoice === v}
                        onClick={() => setScriptPick(v)}
                        title={v === 'dub' ? 'Cut by the dub’s words, as the MP4 says them' : 'Cut by the original speaker’s words'}
                        className={`h-5 px-2 rounded-[4px] text-[11px] cursor-default ${scriptVoice === v ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}
                      >
                        {v === 'dub' ? 'Dub' : 'Original'}
                      </button>
                    ))}
                  </span>
                )}
                {section.id === 'effects' && pageOpen && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = effectsView === 'list' ? 'cards' : 'list';
                      setEffectsView(next);
                      keepLibraryView(next);
                    }}
                    title={effectsView === 'list' ? 'Show as cards' : 'Show as a list'}
                    aria-label={effectsView === 'list' ? 'Show as cards' : 'Show as a list'}
                    className="w-6 h-6 shrink-0 rounded flex items-center justify-center cursor-default text-slate-400 hover:text-slate-100 hover:bg-slate-800"
                  >
                    {effectsView === 'list' ? <LayoutGrid className="w-4 h-4" /> : <List className="w-4 h-4" />}
                  </button>
                )}
                {panels.chat && <NewChatButton host={chat} />}
                {tallButton('library')}
              </div>
              {(section.pages.length > 1 || (pageOpen && SEARCH_SECTIONS.includes(section.id))) && (
                <div className="shrink-0 flex flex-col gap-1.5 p-2 border-b border-edge">
                  {pageOpen && SEARCH_SECTIONS.includes(section.id) && (
                  <label className="h-7 flex items-center gap-2 px-2 rounded-md border border-edge bg-[#0b0c0e] focus-within:border-violet-400/60">
                    <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                    <input
                      value={libraryQuery}
                      onChange={(e) => {
                        // Typing on the Icons page looks for an icon; anywhere else, for everything.
                        if (!libraryQuery) setSearchKind(panel === 'icons' && !panels.captions ? 'icons' : null);
                        setLibraryQuery(e.target.value);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape' && libraryQuery) {
                          e.stopPropagation();
                          setLibraryQuery('');
                        }
                      }}
                      placeholder={panel === 'icons' && !searching ? 'Find an icon: phone, heart, ফুল…' : 'Search titles, effects, looks, files'}
                      aria-label="Search the Library"
                      className="flex-1 min-w-0 bg-transparent text-[12px] text-slate-100 placeholder:text-slate-500 focus:outline-none"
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
                  )}
                  {section.pages.length > 1 && !searching && !effectsTree && (
                    <div role="tablist" aria-label={section.label} className="flex flex-wrap gap-0.5">
                      {section.pages.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          role="tab"
                          aria-selected={pageNow === p.id}
                          onClick={() => openPage(p.id)}
                          className={`h-6 px-2 rounded-md text-[11px] cursor-default ${pageNow === p.id ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-100'}`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <div className={`flex-1 min-h-0 flex ${pageOpen ? '' : 'flex-col'}`}>
              {panels.chat ? <EditChatPanel key={projectId ?? ''} host={chat} /> : panels.script ? scriptPanel : panels.captions ? captionsPanel : panels.screen ? screenPanel : panels.suggest ? suggestPanel : panels.say ? <SayItPanel sayIt={sayIt} /> : panels.story ? <StoryPanel story={story} onSwitch={timelines?.onSwitch} /> : panels.format ? <FormatPanel project={whole?.project ?? null} length={length} aspect={pictureShape()} apply={(change, label) => whole?.apply(change, label)} /> : panels.fix ? <FixPicturePanel host={fixHost} fixing={fixing} /> : (
              <>
              {pageOpen && subPage && subsShown === 'list' && (
                effectsTree ? (
                  <EffectsTree {...subProps} pages={effectsPages} page={panel} onPage={(id) => openPage(id as EffectsPageId)} onFold={() => foldSubs(true)} />
                ) : (
                  <LibrarySubList {...subProps} onFold={() => foldSubs(true)} />
                )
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
              {subPage && subsShown === 'bar' && (effectsTree ? (
                <EffectsBar {...subProps} pages={effectsPages} page={panel} onPage={(id) => openPage(id as EffectsPageId)} onUnfold={subFolded && listFits ? () => foldSubs(false) : undefined} />
              ) : (
                <LibrarySubBar {...subProps} onUnfold={subFolded && listFits ? () => foldSubs(false) : undefined} />
              ))}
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
                  searching || panel !== 'media' && panel !== 'audio' ? '[&>*]:shrink-0' : ''
                }`}
              >
                <LibraryViewProvider value={effectsView}>
                {searching ? (
                  librarySearchView()
                ) : panel === 'speech' ? (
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
                ) : panel === 'generate' ? (
                  <GeneratePage onAdd={() => insertLane.generateAtPlayhead()} making={insertLane.generating} director={director} playhead={clock.currentTime} />
                ) : panel === 'mix' ? (
                  <>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" onClick={() => setWideSound(true)} title="The whole page for sound: EQ, clean up and compressor side by side, the sound's tracks and the mixer" className={leftTool(false)}>
                        <Maximize2 className="w-3.5 h-3.5" /> Whole page
                      </button>
                    </div>
                    {libraryPage(panel)}
                  </>
                ) : panel === 'filters' ? (
                  <>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" onClick={addGrade} title="A Colour grade at the playhead: wheels, curves, LUT" className={leftTool(false)}>
                        <Plus className="w-3.5 h-3.5" /> Add a grade
                      </button>
                      {!wideColor && (
                        <button type="button" onClick={() => setWideColor(true)} title="The whole page for colour: the picture large, wheels, curves and scopes under it, V1 shot by shot" className={leftTool(false)}>
                          <Maximize2 className="w-3.5 h-3.5" /> Whole page
                        </button>
                      )}
                      {!wideColor && (
                        <button type="button" aria-pressed={scopesOpen} onClick={() => setScopesOpen((v) => !v)} title="Waveform, vectorscope and histogram over the picture" className={leftTool(scopesOpen)}>
                          <Activity className="w-3.5 h-3.5" /> Scopes
                        </button>
                      )}
                      <button type="button" aria-pressed={compare} onClick={() => setCompare((v) => !v)} title="The left half as it was, the right half with its look (preview only)" className={leftTool(compare)}>
                        <Columns2 className="w-3.5 h-3.5" /> A|B
                      </button>
                    </div>
                    <div role="tablist" aria-label="Color" className="flex items-center gap-4 border-b border-edge">
                      {([[false, 'Looks'], [true, 'Gallery']] as const).map(([v, label]) => (
                        <button key={label} type="button" role="tab" aria-selected={galleryOpen === v} onClick={() => setGalleryOpen(v)} className={`h-7 -mb-px border-b-2 text-[11.5px] cursor-default ${galleryOpen === v ? 'border-indigo-400 text-white' : 'border-transparent text-slate-400 hover:text-slate-200'}`}>
                          {label}
                        </button>
                      ))}
                    </div>
                    {galleryOpen ? (
                      <GalleryPage
                        stills={stills}
                        project={projectId ?? ''}
                        shown={wipe}
                        onShow={setWipe}
                        onGrab={() => void grabStill()}
                        grabbing={grabbing}
                        cannot={lookAt(looks, clock.currentTime) ? null : 'This shot has no colours yet: add a grade first'}
                        onWear={(still) => wear(still)}
                        onRename={(still, name) => {
                          const next = { ...still, name };
                          setStills((was) => was.map((x) => (x.id === still.id ? next : x)));
                          void keepStill(next).catch(() => setGalleryNote('The new name could not be kept.'));
                        }}
                        onDelete={(still) => {
                          if (wipe === still.id) setWipe(null);
                          setStills((was) => was.filter((x) => x.id !== still.id));
                          void dropStill(still.id).catch(() => setGalleryNote(`${still.name} could not be deleted.`));
                        }}
                        note={galleryNote}
                      />
                    ) : (
                      libraryPage(panel)
                    )}
                  </>
                ) : (
                  libraryPage(panel)
                )}
                </LibraryViewProvider>
              </div>
              </div>
              )}
              </>
              )}
              </div>
              </div>
              </CrashGuard>
              )}
            </aside>
  );
  const soundMixer = (
    <SoundMixer
      mix={mix}
      onChange={onMixChange}
      track={soundShown}
      tracks={audioTracks}
      onTracks={(tracks, next) => onAudioTracksChange?.(tracks, next)}
      clock={clock}
      trackMonitor={trackMonitor}
      onTrackMonitor={onTrackMonitor}
      onTrack={(track) => {
        setSoundTrack(track);
        if (panel !== 'mix' || !leftOpen) openPage('mix');
      }}
      monitor={monitor}
      busListen={busListen}
      onBusListen={setBusListen}
    />
  );
  /** V1's frame at `t`, small. */
  const v1Frame = (t: number) => {
    const at = v1SourceTime(v1.fx, Math.max(0, t)).t;
    return readFramePixels(lightUrl ?? video.url, v1SourceAt(runs, at) ?? at);
  };
  /** Auto balance or Match a shot: reads the frames, then sets the grade it was asked for (as it is by then). */
  const readColours = async (work: () => Promise<Partial<LookGrade> | null>, apply: (patch: Partial<LookGrade>) => void) => {
    setColourNote('Reading the picture…');
    try {
      const patch = await work();
      if (!patch) return setColourNote('This frame is too dark to go by: put the playhead on another.');
      apply(patch);
      setColourNote(null);
    } catch (err) {
      setColourNote(err instanceof Error ? err.message : 'That frame could not be read.');
    }
  };
  const balanced = (px: Uint8ClampedArray, grade: LookGrade) => {
    const found = autoBalance(px);
    return found && { temperature: found.temperature, tint: found.tint, contrast: found.contrast, offset: { ...grade.offset, master: found.offset } };
  };
  const workNow = pickedLook && workOf(pickedLook);
  /** Colours of the picture as that node of a look gets them, in place. */
  const coloursInto = (look: VideoLook | null | undefined, id: string | undefined) => (buf: Float32Array) => {
    if (!look || !id) return;
    const graph = graphOf(look);
    for (const s of compileGraph(graph, 1, { upTo: inputsOf(graph, id)[0] ?? IN, windows: false })) if (s.kind === 'merge' && s.b.lut) runTable(s.b.lut, buf);
  };
  const node = pickedLook ? nodeIn(pickedLook).id : undefined;
  /** A colour of the picture as the picked node gets it. */
  const intoNode = (rgb: [number, number, number]): [number, number, number] => {
    const buf = Float32Array.from(rgb);
    coloursInto(pickedLook, node)(buf);
    return [buf[0], buf[1], buf[2]];
  };
  const lookTools = pickedLook && workNow && {
    pickColour: (then: (rgb: [number, number, number]) => void) =>
      graphed(pickedLook) ? pickColour(null, (rgb) => lookPixel(lookMath({ look: workNow.look, strength: 1, grade: workNow.grade }))(...intoNode(rgb)))(then) : pickColour(pickedLook)(then),
    pickInput: (then: (rgb: [number, number, number]) => void) => pickColour(null, intoNode, true)(then),
    picking: Boolean(picking),
    colours: { still: stillNow, into: coloursInto(pickedLook, node) },
    onBalance: () => {
      const at = clock.currentTime >= pickedLook.start && clock.currentTime < pickedLook.end ? clock.currentTime : (pickedLook.start + pickedLook.end) / 2;
      void readColours(async () => balanced(await v1Frame(at), normalizeGrade(workNow.grade)), (patch) => changeWork(pickedLook.id, (l) => ({ ...l, grade: { ...normalizeGrade(l.grade), ...patch } }), node));
    },
    onMeasure: () => {
      const t = clock.currentTime >= pickedLook.start && clock.currentTime < pickedLook.end ? clock.currentTime : (pickedLook.start + pickedLook.end) / 2;
      const at = v1SourceTime(v1.fx, t).t;
      setColourNote('Reading the picture…');
      // From the video itself: a smaller copy has next to no noise left.
      void framePixels(video.url, v1SourceAt(runs, at) ?? at)
        .then(({ px, w, h }) => {
          const noise = noiseSetFor(noiseLevel(px, w, h));
          setColourNote(noise ? null : 'This frame has next to no noise.');
          if (noise) changeLooks(looksRef.current.looks.map((l) => (l.id === pickedLook.id ? { ...l, noise } : l)));
        })
        .catch(() => setColourNote('That frame could not be read.'));
    },
    onMatch: (to: 'before' | 'playhead') => {
      if (to === 'before' && pickedLook.start < 0.1) return setColourNote('Nothing is before this look: use The playhead’s.');
      const ref = to === 'before' ? pickedLook.start - 0.08 : clock.currentTime;
      void readColours(async () => matchFrames(await v1Frame((pickedLook.start + pickedLook.end) / 2), await v1Frame(ref)), (patch) => changeWork(pickedLook.id, (l) => ({ ...l, grade: { ...normalizeGrade(l.grade), ...patch } }), node));
    },
  };
  const colourClip = insertLane.picked;
  const insertsNow = useRef(inserts);
  insertsNow.current = inserts;
  /** The look's own colours come before its One colour, so the click's colour goes through them first. */
  const pickColour = (look?: ClipLook | VideoLook | null, through?: (rgb: [number, number, number]) => [number, number, number], greys = false) => (then: (rgb: [number, number, number]) => void) => {
    if (picking) return setPicking(null);
    setColourNote(null);
    setPicking(() => (rgb: [number, number, number]) => {
      const before = through ? through(rgb) : look && look.strength > 0 ? lookPixel(lookMath({ look: look.look, strength: look.strength, grade: look.grade, ...('nodes' in look && { nodes: look.nodes }) }))(...rgb) : rgb;
      if (!greys && Math.max(...before) - Math.min(...before) < 0.06) return setColourNote('That spot has hardly any colour: click a stronger one.');
      then(before);
      setPicking(null);
    });
  };
  const clipTools = colourClip && {
    pickColour: pickColour(colourClip.look),
    pickInput: pickColour(null, undefined, true),
    picking: Boolean(picking),
    colours: { read: { key: `${colourClip.id}:${clock.isPlaying ? 'on' : Math.round(clock.currentTime * 2)}`, pixels: () => clipFrame(colourClip) } },
    onBalance: () => void readColours(async () => balanced(await clipFrame(colourClip), normalizeGrade(colourClip.look?.grade)), (patch) => gradeClip(colourClip.id, patch)),
    onMatch: (to: 'before' | 'playhead') => void readColours(async () => matchFrames(await clipFrame(colourClip), await v1Frame(to === 'before' ? colourClip.start : clock.currentTime)), (patch) => gradeClip(colourClip.id, patch)),
  };
  /** A clip's own frame, at the playhead when it is over it, else at its middle. */
  const clipFrame = (clip: VideoInsert) => {
    const end = videoInsertEnd(clip, insertLimit);
    const at = clock.currentTime >= clip.start && clock.currentTime < end ? clock.currentTime : (clip.start + end) / 2;
    return readFramePixels(clip.file, insertFrom(clip) + (clip.freeze ? 0 : (at - clip.start) * insertSpeed(clip)));
  };
  const gradeClip = (id: string, patch: Partial<LookGrade>) => {
    const now = insertsNow.current.find((c) => c.id === id);
    if (now) insertLane.updateClip({ ...now, look: { look: 'grade', strength: now.look?.strength ?? 1, grade: { ...normalizeGrade(now.look?.grade), ...patch } } });
  };
  const deckLook = pickedLook ?? lookAt(looks, clock.currentTime) ?? null;
  const deckWork = deckLook && workOf(deckLook);
  const graphLook = colorPage ? deckLook : pickedLook;
  const nodeGraph = graphLook && (
    <NodeGraph
      key={graphLook.id}
      look={graphLook}
      picked={nodeIn(graphLook).id}
      onPick={(id) => {
        setNodePick({ look: graphLook.id, node: id });
        if (shown !== 'look' || pickedLook?.id !== graphLook.id) pickLook(graphLook.id);
      }}
      onChange={(next) => changeLooks(looksRef.current.looks.map((l) => (l.id === next.id ? next : l)))}
      still={stillNow}
      keys={colorPage}
    />
  );
  /** Keeps the shot at the playhead in the Gallery: V1's frame as it is seen, with the look over it. */
  const grabStill = async () => {
    const look = lookAt(looks, clock.currentTime);
    const v = scopeVideo();
    if (!look || !v || !v.videoWidth) return;
    setGrabbing(true);
    try {
      const w = Math.min(960, v.videoWidth);
      const h = Math.max(1, Math.round((w * v.videoHeight) / v.videoWidth));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      const card = gradeGl();
      if (card?.draw(v, w, h, [{ steps: stepsOfLook(look), t: clock.currentTime - look.start }])) ctx.drawImage(card.canvas, 0, 0);
      else ctx.drawImage(v, 0, 0, w, h);
      const picture = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.88));
      if (!picture) throw new Error('This frame could not be kept.');
      const still: GradeStill = { id: crypto.randomUUID(), name: nextName(stills), project: projectId ?? '', ...(projectName && { projectName }), at: Date.now(), picture, look: stillLook(look) };
      await keepStill(still);
      setStills((was) => [still, ...was]);
      setGalleryNote(null);
    } catch (err) {
      setGalleryNote(err instanceof Error ? err.message : 'This shot could not be kept.');
    } finally {
      setGrabbing(false);
    }
  };
  /** A still's colours on the shot at the playhead: on its look, or a new one over all of the shot. */
  const wear = (still: GradeStill) => {
    const here = pickedLook ?? lookAt(looks, clock.currentTime);
    const shot = shots[shotAt(shots, clock.currentTime)];
    const base = here ?? (shot ? { ...newLook('grade', shot.start, length), start: shot.start, end: Math.min(length, shot.end) } : newLook('grade', clock.currentTime, length));
    const next = wearStill(base, still.look);
    changeLooks(here ? looksRef.current.looks.map((l) => (l.id === here.id ? next : l)) : [...looksRef.current.looks, next]);
    setNodePick(null);
    pickLook(next.id);
    setGalleryNote(`${still.name} is on ${shot ? `shot ${shots.indexOf(shot) + 1}` : 'the look here'}. Ctrl + Z takes it off.`);
  };
  const wipeStill = stills.find((x) => x.id === wipe) ?? null;
  const inspectorAside = (
            <aside
              aria-label="Inspector"
              className={`${PANEL} relative shrink-0 min-h-0 flex-col ${inspectorOpen ? 'flex' : 'hidden'}`}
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
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-300 shrink-0">{chatDraft ? 'Chat' : copyOpen ? 'Copy animation' : screenFind ? 'Screen text' : shown === 'clip' ? 'Clip' : shown === 'text' ? (pickedText?.icon ? 'Icon' : 'Text') : shown === 'caption' ? 'Caption' : shown === 'look' ? 'Look' : shown === 'main' ? 'Video' : shown === 'audio' ? 'Audio' : 'Project'}</span>
                <span className={`text-[11px] text-slate-500 truncate ${identity && !chatDraft ? 'hidden' : ''}`}>
                  {chatDraft
                    ? 'Draft'
                    : copyOpen
                    ? copyG.graphic?.name
                    : screenFind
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
                {shown === 'audio' && dubLine && !screenFind && !copyOpen && <DubLineHeadActions line={dubLine} actions={dubActions} />}
                {shown && !screenFind && !copyOpen && (
                  <button type="button" onClick={unpick} title="Unpick, and see the project" aria-label="Unpick" className="w-6 h-6 shrink-0 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center cursor-default">
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {/* On the Color page the nodes are always there, over whatever is picked */}
              {colorPage && !chatDraft && nodeGraph}
              {chatDraft && <ChatDraftInspector d={chatDraft} host={chat} />}
              {!chatDraft && (
              <CrashGuard name="The Inspector" resetKey={shown ?? 'project'}>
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
                  {timelines?.nests && groupIds.clips.size + groupIds.texts.size > 1 && (
                    <button type="button" disabled={nesting.size > 0} onClick={() => nestOps.current.make()} title="These on a timeline of their own, and one clip here that plays it (Ctrl + Shift + G)" className="shrink-0 h-6 px-2 rounded-md text-teal-100 hover:bg-teal-500/15 disabled:opacity-50 cursor-default inline-flex items-center gap-1 whitespace-nowrap">
                      <Layers2 className="w-3 h-3" />
                      {nesting.size > 0 ? 'Making it…' : 'New timeline'}
                    </button>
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
                  label={`${tabKind === 'project' ? 'Project' : shown === 'clip' ? 'Clip' : shown === 'text' ? 'Text' : shown === 'main' ? 'Video' : shown === 'look' ? 'Look' : 'Caption'} settings`}
                  tabs={tabsShown}
                  value={tabNow}
                  onChange={(id) => setInspectorTab((was) => ({ ...was, [tabKind]: id }))}
                  className="px-1"
                />
              )}
              <div ref={inspectorBodyRef} className={`flex-1 min-h-0 flex flex-col gap-3 p-3 ${shown === 'text' && !screenFind && !copyOpen ? 'overflow-hidden' : 'overflow-y-auto overflow-x-hidden custom-scrollbar [&>*]:shrink-0'}`}>
                {copyOpen ? (
                  <CopyGraphicInspector copy={copyG} />
                ) : multiClips ? (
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
                  {tabNow === 'video' && insertLane.picked && endSlideDesk && <EndSlideCard desk={endSlideDesk} clip={insertLane.picked} />}
                  {tabNow === 'file' && insertLane.picked && insertLane.picked.still !== 'blur' && insertLane.picked.still !== 'solid' && (
                    <TakesCard host={insertLane.pickedTakes} onStart={() => insertLane.openTakes()} locked={Boolean(videoTracks?.locked?.includes(insertTrack(insertLane.picked)))} />
                  )}
                  {tabNow === 'file' && insertLane.picked && !insertLane.picked.still && (
                    <RenderCard
                      state={renderState(insertLane.picked)}
                      heavy={isHeavy(insertLane.picked)}
                      share={renderShare(insertLane.picked.id)}
                      onStart={() => insertLane.picked && renderClip(insertLane.picked)}
                      onStop={() => insertLane.picked && renders.stop(insertLane.picked.id)}
                      onOff={() => insertLane.picked && insertLane.renderOff(insertLane.picked.id)}
                    />
                  )}
                  {tabNow === 'file' && insertLane.picked ? (
                    <ClipFilePanel
                      clip={insertLane.picked}
                      limit={insertLimit}
                      media={media.find((m) => insertLane.picked && mediaKey(m.file) === mediaKey(insertLane.picked.file)) ?? null}
                      locked={Boolean(videoTracks?.locked?.includes(insertTrack(insertLane.picked)))}
                      onShowInMedia={() => insertLane.picked && findInMedia(insertLane.picked)}
                      onReplace={() => insertLane.picked && insertLane.replace(insertLane.picked.id)}
                    />
                  ) : tabNow === 'color' ? (
                    <ClipColour {...clipTools} colourNote={colourNote} look={insertLane.picked?.look} still={stillNow} onChange={(look) => insertLane.picked && insertLane.updateClip({ ...insertLane.picked, look })} />
                  ) : (
                  <ClipPanel
                    part={tabNow === 'transition' || tabNow === 'effects' ? tabNow : 'video'}
                    focus={clipFocus}
                    clip={insertLane.picked}
                    clips={inserts}
                    limit={insertLimit}
                    playhead={clock.currentTime}
                    onChange={insertLane.updateClip}
                    onSpeed={(speed) => insertLane.picked && insertLane.setSpeed(insertLane.picked.id, speed)}
                    onFreeze={insertLane.freezeAtPlayhead}
                    onReverse={() => insertLane.picked && void insertLane.reverse(insertLane.picked.id)}
                    busy={insertLane.importing}
                    onSeek={onSeek}
                    frameAspect={pictureShape()}
                    masks={maskDesk}
                    maskAspect={maskShape && maskShape.width / maskShape.height}
                    stick={{ follower, picking: pickThing?.id === insertLane.picked?.id, onPick: stickClip, onLeave: () => setPickThing(null) }}
                  />
                  )}
                  {tabNow === 'effects' && insertLane.picked && (
                    <ClipLooksPanel
                      clip={insertLane.picked}
                      limit={insertLimit}
                      looks={looks}
                      onGo={(look) => {
                        onSeek(look.start);
                        pickLook(look.id);
                      }}
                      onOpenLooks={() => openPage('filters')}
                    />
                  )}
                  </>
                ) : shown === 'text' ? (
                  <>
                  {storyDesk && storyOpen && tabNow === 'text' && textsNow.some((t) => t.id === selectedTextId) && (
                    <SuperTextCard key={selectedTextId} item={textsNow.find((t) => t.id === selectedTextId)!} story={story} desk={storyDesk} texts={textsNow} onChange={onTextsChange} />
                  )}
                  <TextPanel
                    part="editor"
                    tracker={textTracker}
                    videoUrl={lightUrl ?? video.url}
                    stick={{
                      follower,
                      picking: pickThing?.id === selectedTextId,
                      onPick: (item) => stickPicked(item),
                      onScene: stickPicked,
                      onLeave: () => setPickThing(null),
                      onChange: (item, follow) => onTextsChange(textsRef.current.map((t) => (t.id !== item.id ? t : follow ? { ...t, follow } : stickText(t, undefined, heldIn(t))))),
                      stale: (item) =>
                        !item.follow
                          ? null
                          : !sameView(item.follow.view, onScreen())
                            ? 'The picture’s size or place has changed since: pick the thing again.'
                            : !followCovers(item.follow, 0, item.end - item.start)
                              ? 'The text shows for longer than the thing was looked for: pick it again.'
                              : null,
                    }}
                    section={tabNow === 'style' || tabNow === 'animation' || tabNow === 'position' || tabNow === 'time' ? tabNow : 'text'}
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
                    onStretch={(end) => saveCaptions(captions.map((c, n) => (n === selected ? { ...c, end, placed: true } : c)))}
                    hasNext={selected + 1 < cues.length}
                    key={selected}
                    highlight={captionStyle.highlight}
                    language={targetLanguage}
                    onHighlight={(highlight) => onCaptionStyleChange({ ...captionStyle, highlight })}
                    onText={(text) => saveCaptions(captions.map((c, n) => (n === selected ? { ...c, text } : c)))}
                    onNudge={(edge, frames) => {
                      const next = trimCaption(captions, selected, edge, captions[selected][edge] + frames / timecodeFps(), total).cues;
                      if (next !== captions) saveCaptions(next);
                    }}
                    onMerge={() => captionOps.current.join(selected)}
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
                        where={everyCaption ? captionsPicked : `all ${cues.length} captions (the animation itself: ${pickedCaptions.length > 1 ? `the ${pickedCaptions.length} picked` : own ? `this caption's own` : 'as for all'})`}
                        tune={captionTune(captionStyle)}
                        onTune={(tune) => onCaptionStyleChange(withCaptionTune(captionStyle, tune))}
                        onApply={applyMotion}
                        onApplyAll={now && !everyCaption ? () => applyMotionToAll(now) : undefined}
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
                  <DubLineInspector onOpenProject={copyDesk?.open} line={dubLine} actions={dubActions} onSeek={onSeek} language={targetLanguage} texts={lineTexts?.(dubLine.cueIds) ?? []} onTextChange={onLineTextChange} />
                ) : shown === 'main' ? (
                  <>
                    {/* V1's tabs (2026-12-19): the picture, and the effects on its own cuts */}
                    {tabNow === 'cuts' ? (
                      onCutFxChange ? (
                        <InspectorCard icon={Blend} title="Transitions on V1's cuts" value={cutFx.length ? String(cutFx.length) : 'none'} foldable={false}>
                          <V1CutFxList cutFx={cutFx} onCutFx={onCutFxChange} onSeek={onSeek} smooth={smoothStates} onPlayCut={playCut} playing={cutPlaying} />
                        </InspectorCard>
                      ) : null
                    ) : tabNow === 'effects' ? (
                      <>
                      {(() => {
                        // On V1 itself: a look over this piece (or all of it) on the Look lane, made when first asked for.
                        const span = v1Scope === 'piece' && v1PieceNow ? v1PieceNow : { start: 0, end: length };
                        const over = looks.find((l) => Math.abs(l.start - span.start) < 0.05 && Math.abs(l.end - span.end) < 0.05 && !l.window && (l.only || l.fx?.blur));
                        const look = over ?? { ...newLook('grade', span.start, length), start: span.start, end: span.end };
                        return (
                          <PersonCard
                            look={look}
                            onChange={(next) => {
                              const bare = !next.only && !next.fx && !next.key && next.look === 'grade' && JSON.stringify(normalizeGrade(next.grade)) === JSON.stringify(NEUTRAL_GRADE);
                              changeLooks(over ? (bare ? looks.filter((l) => l !== over) : looks.map((l) => (l === over ? next : l))) : [...looks, next]);
                              // A side picked: its colours are on the look, opened there.
                              if (next.only && next.only !== look.only) pickLook(next.id);
                            }}
                          />
                        );
                      })()}
                      <V1FxPanel
                        part="effects"
                        transform={v1}
                        keys={v1Keys}
                        onChange={(t, keys) => onMainTransformChange?.(t, keys)}
                        piece={v1PieceNow}
                        length={length}
                        scope={v1Scope}
                        onScope={setV1Scope}
                        playhead={clock.currentTime}
                        aspect={videoSize ? videoSize.width / videoSize.height : undefined}
                        onSeek={onSeek}
                        focus={clipFocus}
                      />
                      </>
                    ) : (
                    <>
                    {v1PieceNow && videoFile && (v1StateOf(v1PieceNow) !== 'none' || renderShare(v1RenderId(v1PieceNow)) !== null || v1Heavy(v1PieceNow.start, v1PieceNow.end, v1Parts)) && (
                      <RenderCard
                        state={v1StateOf(v1PieceNow)}
                        heavy={v1Heavy(v1PieceNow.start, v1PieceNow.end, v1Parts)}
                        share={renderShare(v1RenderId(v1PieceNow))}
                        onStart={() => renderV1(v1PieceNow)}
                        onStop={() => renders.stop(v1RenderId(v1PieceNow))}
                        onOff={() => keepV1(null, v1PieceNow)}
                      />
                    )}
                    {v1PickNow && (() => {
                      const out = (trimNow.removed ?? []).some((r) => (v1PickNow.start + v1PickNow.end) / 2 > r.start && (v1PickNow.start + v1PickNow.end) / 2 < r.end);
                      const piece0 = pieces.find((p) => Math.abs(p.start - v1PickNow.start) < 1e-3);
                      return (
                        <div className={`mb-3 rounded-lg border px-3 py-2.5 ${out ? 'border-rose-500/40 bg-rose-500/[0.06]' : 'border-edge bg-slate-900/60'}`}>
                          <div className="flex items-center gap-2 text-[12px]">
                            <span className="font-semibold text-slate-100">V1 piece</span>
                            <span className={`text-[11px] ${out ? 'text-rose-300' : 'text-emerald-300'}`}>{out ? 'Left out of the MP4' : 'In the MP4'}</span>
                          </div>
                          <div className="mt-1 font-mono text-[11.5px] tabular-nums text-slate-400">
                            {formatTimecode(v1PickNow.start)} – {formatTimecode(v1PickNow.end)}
                          </div>
                          {onArrangeV1 && !out && (() => {
                            const piece = pieces.find((p) => Math.abs(p.start - v1PickNow.start) < 1e-3);
                            if (!piece) return null;
                            const at = clock.currentTime;
                            const small = 'h-6 min-w-6 px-1.5 rounded-md text-[11.5px] tabular-nums border border-edge text-slate-200 hover:bg-white/5';
                            return (
                              <div className="mt-2 flex flex-col gap-1.5 text-[11.5px]">
                                {([['start', 'Start', piece.start, piece.from], ['end', 'End', piece.end, Math.max(0, duration - piece.from - (piece.end - piece.start))]] as const).map(([kind, name, edge, spare]) => (
                                  <div key={kind} className="flex items-center gap-1">
                                    <span className="flex-1 min-w-0 truncate text-slate-300" title="Video still there past this edge: drag the edge out to bring it back">
                                      {name} <span className="text-slate-500 tabular-nums">· {spare.toFixed(1)} s spare</span>
                                    </span>
                                    <button type="button" className={small} aria-label={`${name} one frame earlier`} title="One frame earlier" onClick={() => nudgeV1(kind, -1 / timecodeFps())}>−1</button>
                                    <button type="button" className={small} aria-label={`${name} one frame later`} title="One frame later" onClick={() => nudgeV1(kind, 1 / timecodeFps())}>+1</button>
                                    <button type="button" className={small} title={`The ${kind} to the playhead`} onClick={() => nudgeV1(kind, at - edge)}>To playhead</button>
                                  </div>
                                ))}
                                {whole && (() => {
                                  // Its sound's own ends (J and L cuts), a frame at a time. Where the sounds of two pieces meet, that cut moves.
                                  const n = pieces.indexOf(piece);
                                  const spans = soundSpans(pieces);
                                  const nudge = (kind: 'start' | 'end', d: number) => {
                                    const asked: SoundEdit = kind === 'end' ? { kind: spans[n + 1] && Math.abs(spans[n + 1].start - spans[n].end) < 1e-3 ? 'roll' : 'end', piece: n } : spans[n - 1] && Math.abs(spans[n - 1].end - spans[n].start) < 1e-3 ? { kind: 'roll', piece: n - 1 } : { kind: 'start', piece: n };
                                    const result = editSound(pieces, duration, asked, d);
                                    if (result) v1Sound.current.edit(result.runs, result.by, asked);
                                    else setEditNote(`V1's sound cannot ${kind} further that way.`);
                                  };
                                  const apart = (s: number) => (Math.abs(s) < 1e-3 ? 'with the picture' : `${s > 0 ? '+' : '−'}${Math.abs(s).toFixed(2)} s`);
                                  return (
                                    <>
                                      {([['start', 'Sound starts', spans[n].start, spans[n].start - piece.start], ['end', 'Sound ends', spans[n].end, spans[n].end - piece.end]] as const).map(([kind, name, edge, off]) => (
                                        <div key={kind} className="flex items-center gap-1">
                                          <span className="flex-1 min-w-0 truncate text-slate-300" title="V1's sound apart from its picture: drag its edge on the Original track, or a frame at a time here">
                                            {name} <span className={`tabular-nums ${Math.abs(off) < 1e-3 ? 'text-slate-500' : 'text-amber-200'}`}>· {apart(off)}</span>
                                          </span>
                                          <button type="button" className={small} aria-label={`${name} one frame earlier`} title="One frame earlier" onClick={() => nudge(kind, -1 / timecodeFps())}>−1</button>
                                          <button type="button" className={small} aria-label={`${name} one frame later`} title="One frame later" onClick={() => nudge(kind, 1 / timecodeFps())}>+1</button>
                                          <button type="button" className={small} title={`The sound's ${kind} to the playhead`} onClick={() => nudge(kind, at - edge)}>To playhead</button>
                                        </div>
                                      ))}
                                    </>
                                  );
                                })()}
                              </div>
                            );
                          })()}
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            {!out && piece0 && soundApart(piece0) && (
                              <button type="button" onClick={() => v1Sound.current.reset(pieces.indexOf(piece0!))} title="The sound starts and ends with the picture again" className="h-7 px-2.5 rounded-md text-[12px] text-slate-200 border border-edge hover:bg-white/5">
                                Sound with picture
                              </button>
                            )}
                            {inPieces && !out && (
                              <>
                                <button type="button" onClick={() => v1Ops.current.remove(false)} disabled={pieces.length < 2} title="Take it off and leave the gap (Delete)" className="h-7 px-2.5 rounded-md text-[12px] text-slate-200 border border-edge hover:bg-white/5 disabled:opacity-40">
                                  Delete
                                </button>
                                <button type="button" onClick={() => v1Ops.current.remove(true)} disabled={pieces.length < 2} title="Take it off and move what comes after it up (Shift + Delete)" className="h-7 px-2.5 rounded-md text-[12px] text-slate-200 border border-edge hover:bg-white/5 disabled:opacity-40">
                                  Ripple delete
                                </button>
                              </>
                            )}
                            {(out || pieces.length > 1) && <button
                              type="button"
                              onClick={() => v1Ops.current.toggle()}
                              title={out ? 'Put this piece back in the MP4 (Delete)' : 'Leave this piece out of the MP4 and DaVinci only: the timeline keeps it, and nothing moves'}
                              className={`h-7 px-2.5 rounded-md text-[12px] border ${out ? 'font-medium border-emerald-500/50 text-emerald-200 hover:bg-emerald-500/10' : 'border-edge text-slate-300 hover:bg-white/5'}`}
                            >
                              {out ? 'Put back' : 'Leave out of MP4'}
                            </button>}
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
                            MP4 length {formatTimecode(keptSeconds(trimNow) + leadIn).slice(3)} {captionsLinked ? '· the dub, captions and clips go with a piece' : '· Link is off: only V1 and its own sound move'}
                          </p>
                        </div>
                      );
                    })()}
                    {v1PieceNow && !pieces.find((p) => p.start === v1PieceNow.start)?.removed && onMainTransformChange && !v1Off && (() => {
                      const set = fadesOf(v1.fades, v1PieceNow);
                      const most = Math.max(0.1, Math.min(10, v1PieceNow.end - v1PieceNow.start));
                      return (
                        <InspectorCard
                          icon={Blend}
                          title="Fade"
                          value={set.in || set.out ? 'On' : 'None'}
                          foldable={false}
                          onReset={() => {
                            const { fades: _was, ...rest } = v1;
                            const fades = setFade(setFade(cleanFades(v1.fades), v1PieceNow, 'in', 0), v1PieceNow, 'out', 0);
                            onMainTransformChange({ ...rest, ...(fades.length > 0 && { fades }) }, v1Keys);
                          }}
                          resetDisabled={!set.in && !set.out}
                          resetTip="No fades on this piece"
                        >
                          <InspectorRange label="Fade in" value={set.in} min={0} max={most} step={0.05} shown={`${set.in.toFixed(2)} s`} onChange={(v) => v1FadeSet.current(v1PieceNow, 'in', v)} def={0} />
                          <InspectorRange label="Fade out" value={set.out} min={0} max={most} step={0.05} shown={`${set.out.toFixed(2)} s`} onChange={(v) => v1FadeSet.current(v1PieceNow, 'out', v)} def={0} />
                        </InspectorCard>
                      );
                    })()}
                    <ShotsCard finder={shotFinder} cuts={v1CutTimes.length} />
                    <MainTransformPanel
                      transform={v1}
                      keys={v1Keys}
                      playhead={clock.currentTime}
                      onChange={(t, keys) => onMainTransformChange?.(t, keys)}
                      onSeek={onSeek}
                      span={pieces.find((p) => clock.currentTime >= p.start && clock.currentTime < p.end) ?? null}
                    />
                    <div className="mt-3">
                      <V1FxPanel
                        part="video"
                        transform={v1}
                        keys={v1Keys}
                        onChange={(t, keys) => onMainTransformChange?.(t, keys)}
                        piece={v1PieceNow}
                        length={length}
                        scope={v1Scope}
                        onScope={setV1Scope}
                        playhead={clock.currentTime}
                        aspect={videoSize ? videoSize.width / videoSize.height : undefined}
                        onSeek={onSeek}
                        focus={clipFocus}
                        masks={maskDesk}
                      />
                    </div>
                    </>
                    )}
                  </>
                ) : shown === 'look' && pickedLook ? (
                  <LookInspector
                    part={tabNow === 'tools' || tabNow === 'curves' || tabNow === 'nodes' || tabNow === 'window' ? tabNow : 'look'}
                    wide={colorPage}
                    {...lookTools}
                    {...(graphed(pickedLook) && { whole: pickedLook, onWhole: (next: VideoLook) => changeLooks(looksRef.current.looks.map((l) => (l.id === next.id ? next : l))) })}
                    node={nodeIn(pickedLook)}
                    onNode={(patch) => {
                      const graph = graphOf(pickedLook);
                      const id = nodeIn(pickedLook).id;
                      changeLooks(looksRef.current.looks.map((l) => (l.id === pickedLook.id ? withGraph(l, { ...graph, nodes: graph.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) }) : l)));
                    }}
                    graph={!colorPage && nodeGraph}
                    colourNote={colourNote}
                    onDraw={() => setDrawingWindow((v) => !v)}
                    drawing={drawingWindow}
                    tracking={
                      workNow?.window && (
                        <div className="flex flex-col items-start gap-1.5">
                          <button
                            type="button"
                            onClick={() => (follower.busy?.id === pickedLook.id ? follower.stop() : trackWindow(pickedLook))}
                            title="Finds what is inside the window at the playhead all through the look, and keeps the window on it"
                            className="h-7 px-2.5 rounded-md border border-edge text-[11px] text-slate-200 hover:bg-white/5 cursor-default"
                          >
                            {follower.busy?.id === pickedLook.id ? `Stop tracking · ${Math.round(follower.busy.share * 100)} %` : workNow.window.points?.length ? 'Track again' : 'Track the window'}
                          </button>
                          {workNow.window.points?.length ? <span className="text-[11px] text-slate-400">Follows through {workNow.window.points.length} points. Moving it by hand lets go.</span> : null}
                          {follower.note?.id === pickedLook.id && <span className="text-[11px] text-slate-400">{follower.note.text}</span>}
                        </div>
                      )
                    }
                    look={workNow!}
                    still={stillNow}
                    playhead={clock.currentTime}
                    length={length}
                    onChange={(next) => changeWork(next.id, () => next)}
                    onDelete={() => {
                      changeLooks(looks.filter((l) => l.id !== pickedLook.id));
                      setSelectedLookId(null);
                      setFocus(null);
                    }}
                  />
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
                      <InspectorCard icon={Orbit} title="Animation of every caption" value={captionStyle.smart.on ? 'Smart Auto' : captionStyle.motion === OWN_MOTION ? 'Your own' : presetById(captionStyle.motion)?.name ?? 'None'} open={motionOpen}>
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
                  <>
                  {hdrVideo && onMainTransformChange && (
                    <InspectorCard icon={Film} title="HDR video" foldable={false}>
                      <Select
                        size="sm"
                        ariaLabel="HDR video"
                        title="An HDR video looks grey and flat in an ordinary MP4 unless its colours are brought to normal ones"
                        className="w-full"
                        value={v1.hdr ?? 'normal'}
                        onChange={(v) => {
                          const { hdr: _was, ...rest } = v1;
                          onMainTransformChange(v === 'keep' ? { ...rest, hdr: 'keep' } : rest, v1Keys);
                        }}
                        options={[
                          { value: 'normal', label: 'Bring to normal colours' },
                          { value: 'keep', label: 'Keep as it is' },
                        ]}
                      />
                    </InspectorCard>
                  )}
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
                    onMix={() => openPage('mix')}
                  />
                  </>
                )}
              </div>
              {shown === 'clip' && insertLane.picked && !multiClips && !copyOpen && (
                <ClipAttributeBar
                  changed={inspectorChanged}
                  clip={insertLane.picked}
                  copied={copiedAttributes}
                  onCopy={() => insertLane.picked && setCopiedAttributes(copyClipAttributes(insertLane.picked))}
                  onChange={insertLane.updateClip}
                  locked={Boolean(videoTracks?.locked?.includes(insertTrack(insertLane.picked)))}
                />
              )}
              {shown === 'text' && pickedText && !screenFind && !copyOpen && multi.length <= 1 && (
                <AttributeBar
                  what="text"
                  copyTip="Copy its look and animation: font, size, colours, effect, how it comes in, moves and goes (not its words, place or time)"
                  onCopy={() => {
                    // Everything but what makes it this text: its words, place, time, lane and keyframes.
                    const { id: _id, text: _text, sub: _sub, start: _start, end: _end, x: _x, y: _y, behind: _behind, screen: _screen, copy: _copy, keys: _keys, tracked: _tracked, follow: _follow, lottie: _lottie, comp: _comp, words: _words, swaps: _swaps, ...look } = pickedText;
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
              {shown === 'caption' && captions[picked] && !screenFind && !copyOpen && multi.length <= 1 && (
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
              </CrashGuard>
              )}
            </aside>
  );
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Video edit"
      // Under the app's bar, which stays: Video edit is its fourth step (2026-12-22).
      className="ve-pro vs-studio fixed inset-x-0 bottom-0 z-[45] flex flex-col bg-[#0b0c0d] text-slate-100"
      style={{ top: barHeight }}
    >
      <PageScrollLock />

      {motionItem?.comp&&createPortal(<CompEditor fresh={motionItem===draftMotion} backdrop={motionBackdrop(motionItem)} comp={grownForGood(motionItem.comp)} words={motionItem.sub} title={motionItem.sub}
        sound={compSound} from={motionItem.start} length={motionItem.end-motionItem.start} at={heldTime(motionItem.comp,(clock.currentTime-motionItem.start)*1000,(motionItem.end-motionItem.start)*1000)/1000}
        onChange={comp=>{
         if(draftMotion&&!textsRef.current.some(t=>t.id===motionItem.id)){
          onTextsChange([...textsRef.current,{...motionItem,comp}].sort((a,b)=>a.start-b.start))
          setDraftMotion(null);pickTextBar(motionItem.id)
         }else onTextChange(motionItem.id,{comp,...(motionItem.copy?.graphic?{copy:{...motionItem.copy,own:true}}:{})},true)
        }} onClose={()=>{setMotionId(null);setDraftMotion(null)}}/>,document.body)}
      {/* Video edit's own buttons sit in the app's bar, before Export (ExpressDubWizard) */}
      {barSlot && createPortal(
        <div className="vs-bar">
        <button type="button" title="Undo (Ctrl + Z)" aria-label="Undo" onClick={onUndo}><Undo2 /></button>
        <button type="button" title="Redo (Ctrl + Shift + Z)" aria-label="Redo" onClick={onRedo}><Redo2 /></button>
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={barMenu !== null}
          aria-label="More for Video edit"
          title="More: layouts, and panels on another display"
          onClick={(ev) => {
            const box = ev.currentTarget.getBoundingClientRect();
            setBarMenu({ x: box.right - 230, y: box.bottom + 6 });
          }}
        >
          <Ellipsis />
        </button>
        </div>,
        barSlot
      )}
      {renderExport?.({ v1Fades: v1Placed, trim: trimmed ? trimNow : null, length, insertLimit, videoSize, captions: captionsOff ? [] : cuesOnPicture })}


      {barMenu && (
        <PopupMenu
          x={barMenu.x}
          y={barMenu.y}
          title="Video edit"
          label="More for Video edit"
          headings={['Layout', 'Panels']}
          groups={[
            [1, 2, 3].flatMap((id) => [
              { label: `Recall layout ${id}`, icon: LayoutTemplate, on: () => recallLayout(id) },
              { label: `Save as layout ${id}`, on: () => saveLayout(id) },
            ]),
            [
              { label: detachedLibrary.detached ? 'Dock the left panel' : 'Left panel on another display', icon: PanelLeft, on: () => { if (!detachedLibrary.detached && !leftOpen) showPanel('library', true); detachedLibrary.toggle(); } },
              { label: detachedInspector.detached ? 'Dock the Inspector' : 'Inspector on another display', icon: PanelRight, on: () => { showPanel('inspector', true); detachedInspector.toggle(); } },
              { label: 'Project settings', icon: Settings2, on: () => { unpick(); setMulti([]); showPanel('inspector', true); setInspectorTab((was) => ({ ...was, project: 'mp4' })); } },
            ],
          ]}
          onClose={() => setBarMenu(null)}
        />
      )}
      <div ref={outerRef} className="flex-1 min-h-0 flex" onPointerDownCapture={e=>{
        if(!(e.target as Element).closest('.vs-source,[aria-label="Viewer"]')&&dual)showProgram()
      }}>
        {(tall.library || soundPage) && detachedLibrary.render(libraryAside)}
        <div ref={bodyRef} className="relative flex-1 min-w-0 min-h-0 flex flex-col">
          {/* The panels side by side with no line between them (user, 2026-12-18); their edges still drag */}
          <div className={soundPage ? 'shrink-0 flex h-[clamp(250px,34%,340px)]' : 'flex-1 min-h-0 flex'}>
          <div className="flex-1 min-w-0 min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 flex">
            {/* Effects Library, as Resolve's: the kinds down the left, what the picked one holds beside them; a click on the lit kind folds it to the list */}
            {!tall.library && !soundPage && detachedLibrary.render(libraryAside)}
            {timelines && (
              <TimelineImportWindow
                open={bringIn}
                onClose={() => setBringIn(false)}
                media={media}
                video={{ name: video.name, file: async () => {
                  const f = await videoFile?.().catch(() => null);
                  return f ? (f instanceof File ? f : new File([f], video.name, { type: f.type })) : null;
                } }}
                onMake={(name, clips, files) => {
                  if (files.length) onMediaChange?.([...mediaNow.current, ...files]);
                  timelines.onBringIn(name, clips);
                }}
              />
            )}


            {soundPage && (
              <CrashGuard name="The Sound page" className="flex-1 min-w-0">
                <SoundPage
                  {...soundProps}
                  pages={section.pages.map((p) => ({ id: p.id, label: p.label }))}
                  page={panel}
                  onPage={(id) => openPage(id as PageId)}
                  onClose={() => setWideSound(false)}
                />
              </CrashGuard>
            )}
             {angles&&!soundPage&&<Angles items={media} mainName={video.name} lines={angleLines} live={clock.getLiveTime} time={clock.currentTime} play={clock.isPlaying} limit={insertLimit} inserts={inserts} tracks={videoTracks} close={()=>setAngles(false)} mainFile={videoFile && (async()=>{const f=await videoFile().catch(()=>null);return f&&(f instanceof File?f:new File([f],video.name))})}
              save={cuts=>{if(!cuts.length)return;onInsertsChange([...inserts,...cuts],insertLimit,undefined,{linked:true});setEditNote(cuts.length+' camera cuts added on V'+insertTrack(cuts[0]))}}/>}
            {dual&&!angles&&!soundPage&&<section aria-label="Source monitor"  className="vs-source" data-active={sourceShown} onPointerDownCapture={focusSource}>
              <div className="vs-source-title"><b>Source</b><span>{source?.file.name??video.name}</span>
              {source&&<button type="button" title="Return to original" onClick={()=>setSource(null)}><X/></button>}</div>
              <div className="relative flex-1 min-h-0"><SourceViewer key={sourceId} active={sourceShown&&!motionItem} named file={source?.file} sourceUrl={video.url} light={lightSource}
                marks={sourceMarks[sourceId]??{in:0,out:null}} onMarks={value=>setSourceMarks(m=>({...m,[sourceId]:value}))}
                track={insertLane.dest??(insertLane.picked?insertTrack(insertLane.picked):2)} busy={insertLane.status==='Reading video and audio…'}
                onPlace={placeSource} onPreview={insertLane.previewFill} at={sourceAt} onSubclip={(from,to)=>void makeSubclip(from,to)}/></div>
            </section>}
            {/* Program: the picture as the MP4 will show it; its controls sit in a bar over it, never on the picture */}
            <section
              aria-label="Program"
              data-ai-follow={aiFollow.following && aiLane ? '' : undefined}
              className={`${PANEL} relative flex flex-col ${soundPage ? 'flex-[0_0_clamp(320px,24vw,480px)]' : 'flex-1'} min-w-0 min-h-0 overflow-hidden [container-type:size]`}
            >
              <div className="order-2 relative flex-1 min-h-0">
              <div
                ref={stageRef}
                className={`absolute inset-0 overflow-hidden bg-[#0b0c0d] fullscreen:bg-black ${picking ? '[&_*]:!cursor-crosshair cursor-crosshair' : view.z !== 1 ? 'cursor-grab active:cursor-grabbing' : ''}`}
                onPointerDownCapture={(e) => {
                  if (!picking || e.button !== 0) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const rgb = colourUnder(e.currentTarget, e.clientX, e.clientY);
                  if (rgb) picking(rgb);
                  else setColourNote('No picture there: click on the video.');
                }}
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
                  video={video}
                  clock={clock}
                  frame={frame}
                  videoSize={videoSize}
                  onAspect={setAspect}
                  insert={
                    inserts.length > 0 || chatShown.length > 0 ? (
                      <>
                      <VideoInsertPicture
                        clips={lightClips((preview?.inserts ?? clipsWithDrafts(chatShown, inserts, insertLimit)).map(played))}
                        own={ownColored ? false : undefined}
                        limit={insertLimit}
                        clock={clock}
                        tracks={videoTracks}
                        picked={focus === 'clip' && insertLane.picked ? { id: insertLane.picked.id, onChange: insertLane.updateClip } : null}
                      />
                      {chatCompare && !preview && comparable(chatDraft) && chatDraft.clip.start <= clock.currentTime && clock.currentTime < videoInsertEnd(chatDraft.clip, insertLimit) && (
                        <ChatCompare d={chatDraft} limit={insertLimit} draw={(clip) => <VideoInsertPicture clips={[clip]} limit={insertLimit} clock={clock} tracks={null} picked={null} />} />
                      )}
                      </>
                    ) : undefined
                  }
                  insertOver={ownColored ? <VideoInsertPicture own clips={lightClips((preview?.inserts ?? inserts).map(played))} limit={insertLimit} clock={clock} tracks={videoTracks} /> : undefined}
                  looks={preview?.look ? [...looks, preview.look] : looks}
                  cutFx={preview?.cutFx ?? cutFx}
                  removed={trimNow.removed ?? NO_SPANS}
                  move={v1}
                  moveKeys={v1Keys}
                  fx={v1.fx}
                  fades={v1Placed}
                  personVersion={personVersion}
                  smoothCuts={smoothCuts}
                  rendered={v1Rendered}
                  pictureOff={v1Off}
                  compare={compare}
                >
                  {colorPage && galleryOpen && wipeStill && <StillWipe still={wipeStill} aspect={pictureShape()} onClose={() => setWipe(null)} />}
                  {shown === 'look' && tabNow === 'window' && pickedLook && workNow?.window && (
                    <WindowOverlay
                      window={workNow.window}
                      aspect={pictureShape()}
                      clock={clock}
                      from={pickedLook.start}
                      drawing={drawingWindow}
                      onChange={(patch) => changeWork(pickedLook.id, (l) => (l.window ? { ...l, window: { ...l.window, ...patch } } : l))}
                      onDrawn={() => setDrawingWindow(false)}
                    />
                  )}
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
                      const own = (screen.before ? textsNow.filter((t) => !t.screen) : textsNow).filter((t) => t.id !== preview?.hideText && t.id !== sayHides && !chatHides.has(t.id));
                      own.push(...chatTexts);
                      // Say it's draft at its own time while the video plays (in front: cutting the person out waits until it is kept).
                      if (sayDraft && clock.isPlaying) return [...own, sayDraft.behind ? { ...sayDraft, behind: false } : sayDraft];
                      return preview?.text ? [...own, preview.text] : own;
                    })()}
                    selectedTextId={shown === 'text' ? selectedTextId : null}
                    onTextDrag={onTextDrag}
                    onTextOpen={(id) => openInMotion.current(id)}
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
                  {/* Say it's draft while the video stands still: coming, staying and going, over and over */}
                  {sayDraft && !clock.isPlaying && !preview && sayDraft.start <= clock.currentTime && clock.currentTime < sayDraft.end && (
                    <TextMotionCanvas bare item={sayDraft} playing className="absolute inset-0 w-full h-full pointer-events-none" />
                  )}
                  {shown === 'text' && tabNow === 'position' && pickedText?.follow && !pickThing && clock.currentTime >= pickedText.start && clock.currentTime < pickedText.end && <FollowTrail follow={pickedText.follow} from={pickedText.start} clock={clock} onChange={(follow) => onTextsChange(textsRef.current.map((t) => (t.id === pickedText.id ? { ...t, follow } : t)))} />}
                  {!pickThing && (maskOn?.mask || maskOn?.pen) && (shown === 'main' ? tabNow === 'video' && videoSize && onMainTransformChange && !v1Off : shown === 'clip' && maskClip && maskShape && tabNow !== 'color' && tabNow !== 'file') && (
                    <MaskOverlay
                      owner={maskOwner}
                      {...(shown === 'main'
                        ? {
                            masks: v1Masked.masks,
                            onChange: (masks: PathMask[]) => setV1Masks(v1Masked, masks),
                            span: v1Masked,
                            base: v1Masked.start - v1Masked.from,
                            ratio: videoSize!.width / videoSize!.height,
                            layAt: (t: number) => layV1(videoSize!, frame, transformAt(v1, v1Keys, t), t),
                          }
                        : {
                            masks: maskClip!.masks,
                            onChange: (masks: PathMask[]) => insertLane.updateClip({ ...maskClip!, masks }),
                            span: { start: maskClip!.start, end: videoInsertEnd(maskClip!, insertLimit) },
                            base: keyBase(maskClip!),
                            ratio: maskShape!.width / maskShape!.height,
                            layAt: (t: number) => layClip(maskShape!, pictureShape(), transformAt(clipTransform(maskClip!), maskClip!.keys, t - keyBase(maskClip!))),
                          })}
                      aspect={pictureShape()}
                      clock={clock}
                      picked={maskOn.mask}
                      onPick={maskDesk.onPick}
                      pen={maskOn.pen}
                      onPenDone={() => setMaskAt({ clip: maskOwner, mask: null, pen: false })}
                    />
                  )}
                  {pickThing && (
                    <PickThing
                      aspect={pictureShape()}
                      hint={pickThing.hint}
                      onLeave={() => setPickThing(null)}
                      onPick={(box) => {
                        setPickThing(null);
                        pickThing.done(box);
                      }}
                    />
                  )}
                  {panels.chat && <MarkPlace aspect={pictureShape()} mark={chat.state.mark} marking={chat.state.marking} onMark={(mark) => chatStore.set({ mark })} onEnd={() => chatStore.set({ marking: false })} />}
                  {preview?.motionText && <TextMotionCanvas bare item={preview.motionText} playing className="absolute inset-0 w-full h-full pointer-events-none" />}
                  {screenOpen && !copyPage && !framed && !refItem && <ScreenBoxes screen={screen} clock={runs ? { ...clock, currentTime: v1SourceAt(runs, clock.currentTime) ?? -1 } : clock} aspect={videoSize ? videoSize.width / videoSize.height : aspect || 16 / 9} />}
                </FramedPicture>
                </div>
                {/* Before the original's 0, in the lead-in: black, as the MP4 starts */}
                {clock.currentTime < -0.001 && <div aria-hidden="true" className="absolute inset-0 bg-black pointer-events-none" />}
                {/* What the pointer rests on in the Library: shown, not added (a click adds it) */}
                {(preview || sayDraft || chatShown.length > 0) && (
                  <span
                    role="status"
                    className="absolute left-2 top-2 z-20 max-w-[60%] truncate px-1.5 h-5 leading-5 rounded-[2px] border border-white/25 bg-black/60 text-[10px] font-semibold uppercase tracking-[0.06em] text-white pointer-events-none"
                  >
                    {preview ? `Preview · ${preview.label}` : `Draft${sayDraft?.behind ? ' · goes behind the person once kept' : ' · not kept yet'}`}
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
                <V1TrimView store={trimView} url={lightUrl ?? video.url} />
                {trimTarget && trimCut && (
                  <TrimMode target={trimTarget} side={trimCut.side} onSide={(side) => setTrimCut((c) => c && { ...c, side })} line={trimLine} keys={trimKeys} playing={roundPlay !== null} onPlayRound={playRound} onClose={closeTrim} />
                )}
              </div>
              {scopesOpen && !colorPage && !soundPage && (
                <ColourScopes
                  video={scopeVideo}
                  looks={looks}
                  time={scopeTime}
                  onClose={() => setScopesOpen(false)}
                />
              )}
              </div>
              {voiceOver && (
                <VoiceOverBar
                  clock={clock}
                  onSeek={onSeek}
                  onTogglePlay={onTogglePlay}
                  lines={captions}
                  onPlace={(file, at) => dubActions.current?.placeSound(file, at, 'Voice-over') ?? Promise.resolve(null)}
                  onDrop={(key) => dubActions.current?.dropSound(key)}
                  onChangeVoice={onChangeVoiceOf}
                  onClose={() => setVoiceOver(false)}
                />
              )}
              <ViewerBar clock={clock} length={length} leadIn={leadIn} trim={trimmed ? trimNow : null} onSeek={onSeek} onTogglePlay={onTogglePlay} />
              <div
                className="vphead order-1 shrink-0 h-7 pl-2.5 pr-1 relative z-20 flex items-center gap-0.5 min-w-0 bg-slate-950/60 border-b border-black text-[11px]"
                onDoubleClick={(e) => e.stopPropagation()}
              >
                {/* Mock D (2026-12-18): every panel's head the same, its name at the left as the Library's and the Inspector's */}
                <span className="vs-timeline-title">Timeline</span>
                {/* What plays, in the middle of the head, as DaVinci's viewer names its timeline (2026-12-18) */}
                <TimelineName name={timelines?.list.find((t) => t.id === timelines.current)?.name ?? `${targetLanguage} dub`} timelines={timelines} onImport={() => setBringIn(true)} />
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
                {panels.chat && (
                  <button type="button" aria-pressed={chatMarking} onClick={() => chatStore.set({ marking: !chatMarking })} title={chatMarking ? 'Drag over a place on the picture (Esc stops)' : 'Mark a place on the picture: what you say next changes only that place'} className={`${chip} gap-1 px-1.5 ${chatMarking ? 'text-white bg-indigo-500/50' : ''}`}>
                    <SquareDashedMousePointer className="w-3.5 h-3.5" />
                    Mark
                  </button>
                )}
                {panels.chat && comparable(chatDraft) && (
                  <button type="button" aria-pressed={chatCompare} onClick={() => setChatCompare((v) => !v)} title="The picture before and after its last change, either side of a line to drag" className={`${chip} gap-1 px-1.5 ${chatCompare ? 'text-white bg-indigo-500/50' : ''}`}>
                    <Columns2 className="w-3.5 h-3.5" />
                    Compare
                  </button>
                )}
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
                {compare && (
                  <button type="button" aria-pressed onClick={() => setCompare(false)} title="A|B on: the left half as it was, the right half with its look. Click to turn off" className={`${chip} px-1.5 text-[11px] font-bold`}>
                    A|B
                  </button>
                )}
                {scopesOpen && !colorPage && !soundPage && (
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
                <button type="button" aria-pressed={inspectorOpen} aria-label="Inspector" onClick={() => (soundPage ? setSoundInspector((v) => !v) : showPanel('inspector', 'flip'))} title={inspectorOpen ? 'Close the Inspector' : 'Open the Inspector'} className={`${chip} w-6 order-last ${inspectorOpen ? 'text-white' : 'text-slate-500'}`}>
                  <PanelRight className="w-3.5 h-3.5" />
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
                    <div role="menu" aria-label="Picture" className="absolute right-0 top-full mt-2 w-60 max-h-[calc(100cqh-3rem)] overflow-y-auto custom-scrollbar rounded-xl border border-white/10 bg-[#17181e] p-1 shadow-2xl shadow-black/70 text-[12px]">
                      {viewerCheck(dual && !angles, Columns2, 'Source viewer', 'A second viewer beside this one, to mark In and Out on a file before it goes on the timeline', () => { setAngles(false); useDual(angles || !dual); })}
                      {viewerCheck(angles, Camera, 'Multicam', 'Several cameras side by side: cut between them with the number keys', () => { setAngles(!angles); if (!angles) openPage('media'); showProgram(); })}
                      <div aria-hidden="true" className="my-1 border-t border-white/10" />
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
                        onClick={() => {
                          setMoreOpen(false);
                          matchFrame();
                        }}
                        title="The frame at the playhead in its own file, in the Source viewer (F)"
                        className="w-full h-8 px-2 rounded-md flex items-center gap-2 text-left text-slate-200 hover:bg-white/5 cursor-default"
                      >
                        <Crosshair className="w-3.5 h-3.5 text-slate-400" />
                        <span className="flex-1">Match frame</span>
                        <span className="font-mono text-[11px] text-slate-500">F</span>
                      </button>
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
                      {viewerCheck(cacheOn, Zap, 'Heavy parts ready by themselves', 'What is heavy to play (a person cut out, a steadied or smoothed clip) is made into a file while you do nothing here, and plays from it. Red on the ruler: still to be made; blue: ready. The MP4 is always made from the originals.', () => setCacheOn((v) => !v))}
                      {viewerCheck(lightAuto, Film, `Light copies by themselves${lightV1.state === 'making' ? ` · ${Math.round(lightV1.share * 100)}%` : lightV1.state === 'failed' ? ' · none of V1' : ''}`, lightV1.state === 'failed' ? `V1 plays from the video itself. ${lightV1.error ?? ''} Off and on again tries once more.` : 'A big video, or one that is slow to jump in, gets a light copy while you work, and the viewer plays from it: the picture is there at once wherever the playhead goes. The MP4 is always made from the originals.', () => setLightAuto(!lightAuto))}
                      {(lightV1.url || pool.ready > 0) && viewerCheck(lightPlay, Film, 'Play the light copies', 'Off: the viewer plays the videos themselves, at their full size', () => setLightPlay(!lightPlay))}
                    </div>
                  )}
                </div>
              </div>
              <ViewerDrop
                onPreview={(mode, item) => {
                  const m = item && sourceMarks[item.id];
                  insertLane.previewFill(mode, item?.sub?.from ?? m?.in ?? 0, item?.sub?.to ?? m?.out ?? item?.duration ?? 0);
                }}
                onPlace={(mode, item) => {
                  const m = sourceMarks[item.id];
                  void insertLane.placeFromSource(item.file, item.sub?.from ?? m?.in ?? 0, item.sub?.to ?? m?.out ?? item.duration, mode).then(showProgram);
                }}
              />
              {screenOpen && refItem && !sourceShown && !(copyOpen && copyG.view === 'yours') && (
                <div className="absolute inset-0 z-[24]">
                  <ReferenceViewer url={refUrl} name={refItem.file.name} screen={refScreen} aspect={refItem.width && refItem.height ? refItem.width / refItem.height : 16 / 9} seekRef={refSeek} timeRef={refTime} />
                </div>
              )}
              {copyOpen && !sourceShown && copyG.view !== 'yours' && (
                <div className="absolute inset-0 z-[24]">
                  <CopyCompareViewer
                    copy={copyG}
                    url={refItem ? refUrl : video.url}
                    ownUrl={video.url}
                    ownAt={copyG.placed[0]?.start ?? Math.max(0, Math.min(clock.currentTime, length - 1))}
                    ownAspect={videoSize ? videoSize.width / videoSize.height : aspect || 16 / 9}
                  />
                </div>
              )}
              {!dual && sourceShown && source && (
                <div className="absolute inset-0 z-[25]">
                  <SourceViewer
                    key={source.id}
                    file={source.file}
                    light={lightSource}
                    marks={sourceMarks[source.id] ?? { in: 0, out: null }}
                    onMarks={(marks) => setSourceMarks((all) => ({ ...all, [source.id]: marks }))}
                    track={insertLane.dest ?? (insertLane.picked ? insertTrack(insertLane.picked) : 2)}
                    busy={insertLane.status === 'Reading video and audio…'}
                    onPlace={(mode, from, to) => void insertLane.placeFromSource(source.file, from, to, mode).then(() => (mode === 'fit' || mode === 'replace') && showProgram())}
                    onPreview={insertLane.previewFill}
                    at={sourceAt}
                    onSubclip={(from, to) => void makeSubclip(from, to)}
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

          </div>
          {timelineAway && (
            <ShotStrip
              shots={shots}
              still={(t) => thumbNear(thumbs, v1SourceAt(runs, t) ?? t)}
              clock={clock}
              leadIn={leadIn}
              onShot={(shot) => {
                onSeek(shot.start);
                if (shot.look) pickLook(shot.look);
                else if (shown === 'look') unpick();
              }}
            />
          )}
          {/* The Color page's tools, under the picture; the Inspector beside them keeps its height */}
          {colorPage && (
            <ColourDeck
              tall={timelineAway}
              timeline={colorTimeline}
              onTimeline={() => setColorTimeline((v) => !v)}
              look={deckWork}
              colours={{ still: stillNow, into: deckLook ? coloursInto(deckLook, nodeIn(deckLook).id) : undefined }}
              pickInput={(lookTools && pickedLook?.id === deckLook?.id && lookTools.pickInput) || undefined}
              picking={Boolean(picking)}
              onChange={(next) => changeWork(next.id, () => next)}
              onAddGrade={() => {
                if (!deckLook) return addGrade();
                changeWork(deckLook.id, (l) => ({ ...l, look: 'grade', grade: l.grade ?? NEUTRAL_GRADE }));
                pickLook(deckLook.id);
              }}
              onClose={() => setWideColor(false)}
              scopes={<ColourScopes embedded video={scopeVideo} looks={looks} time={scopeTime} onClose={() => setWideColor(false)} />}
            />
          )}
          </div>
            {/* Inspector: what was picked last (a video clip, a text, a caption); with nothing picked, the project and what the MP4 will have */}
            {!tall.inspector && detachedInspector.render(inspectorAside)}
          </div>

          {/* On the Color page the strip of shots stands here: the timeline is out of sight at its own size, not taken away, so the sound it plays and its edits go on */}
          <div className={timelineAway ? 'absolute inset-x-0 bottom-0 flex flex-col invisible pointer-events-none' : 'contents'}>
          {/* The border between the top and the timeline: drag it to give either more room */}
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Timeline height"
            title="Drag to make the timeline taller or shorter · double-click to fit it to its tracks"
            onPointerDown={startSplitDrag}
            onDoubleClick={fitTimelineToTracks}
            className={`relative h-[4px] shrink-0 bg-[#0b0c0d] focus:outline-none ${soundPage ? 'pointer-events-none' : 'cursor-row-resize'}`}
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
            style={soundPage ? { flex: '1 1 0' } : timelineDragged ? { height: timelineHeight } : { maxHeight: Math.max(MIN_TIMELINE_HEIGHT, (bodyTall || window.innerHeight) - MIN_STAGE_HEIGHT) }}
          >
            <div className="flex-1 min-w-0 flex flex-col overflow-y-auto overflow-x-hidden custom-scrollbar">
            {nestedClips.length>0&&<CompoundTimeline key={openCompound} clips={nestedClips} all={inserts} time={clock.currentTime} limit={insertLimit} tracks={videoTracks} selected={insertLane.picked}
              pick={id=>{setMulti([]);insertLane.pick(id)}} seek={onSeek} close={()=>{setOpenCompound(null);setMulti(nestedClips.map(x=>'c:'+x.id))}}
              split={()=>insertLane.splitPicked()} change={next=>onInsertsChange(next,insertLimit,undefined,{linked:true})}/>}
            <CrashGuard name="The timeline">
            {renderTimeline(
              [...insertLane.lanes, ...lanes.map(withV1Clips)]
                .map((lane, n) => ({ lane, n }))
                .sort((a, b) => laneRank(a.lane) - laneRank(b.lane) || a.n - b.n)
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
                    title="Blade (B): a click cuts a clip, V1, a line of the dub, a caption or a text where the line is · Shift + click cuts every track (Ctrl + Shift + B at the playhead) · it lands on the playhead and other edges (Alt: no snap) · Esc or A ends it"
                    aria-label="Blade"
                    className={`w-8 h-8 rounded-md flex items-center justify-center cursor-default ${blade ? 'text-rose-300' : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'}`}
                  >
                    <BladeIcon className="w-4 h-4" />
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
                    {captionsLinked ? <CaptionVoiceIcon className="w-3.5 h-3.5" /> : <CaptionVoiceOffIcon className="w-3.5 h-3.5" />}
                  </button>
                )}
                {insertLane.tools}
                <button
                  type="button"
                  aria-pressed={loopOn}
                  aria-label="Loop"
                  title={`Loop (Ctrl + /): ${loopOn ? 'on' : 'off'}. Plays ${loop.of === 'range' ? 'In to Out' : loop.of === 'picked' ? 'what is picked' : 'the whole timeline'} over and over, ${formatTimecode(loop.start)} – ${formatTimecode(loop.end)} · I and O set In and Out`}
                  onClick={() => editKeys.current.loop()}
                  className={`w-8 h-8 rounded-md flex items-center justify-center cursor-default ${loopOn ? 'text-indigo-300' : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'}`}
                >
                  <Repeat className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-pressed={voiceOver}
                  aria-label="Record a voice-over"
                  title="Record a voice-over from the playhead, on a track of its own"
                  onClick={() => setVoiceOver((v) => !v)}
                  className={`w-8 h-8 rounded-md flex items-center justify-center cursor-default ${voiceOver ? 'text-rose-300' : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'}`}
                >
                  <Mic className="w-3.5 h-3.5" />
                </button>
                <button type="button" aria-pressed={panels.mix} aria-label="Mixer" onClick={() => showPanel('mix', 'flip')} title={panels.mix ? 'Close the mixer beside the timeline' : 'Mixer: levels and meters beside the timeline (the rest of the sound is under Audio)'} className={`w-8 h-8 rounded-md flex items-center justify-center cursor-default ${panels.mix ? 'text-white' : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'}`}>
                  <SlidersVertical className="w-3.5 h-3.5" />
                </button>
              </>,
              undefined, // No transport row: Space plays, [ ] set the speed, the corner shows where and how fast
              soundPage ? { value: soundTracks, onChange: setSoundTracks } : { value: trackView, onChange: setTrackView },
              { foot: aiLane, cache: cacheLine, openOn: storyOpen && trim ? { start: trim.start, end: trim.end } : null,
                // On the Sound page the timeline has all the room under the page's top: the tracks go by that, as when it is dragged.
                room: { body: bodyTall, stage: MIN_STAGE_HEIGHT, dragged: timelineDragged || soundPage, byPage: soundPage, onFit: fitTimelineToTracks },
                blade, setBlade, bladeT, bladeMarks: () => v1EdgeMarks.current(),
                cutAll: whole && ((t) => wholeOps.current.cutAll(t)),
                trimLine: trimCut && roundPlay === null ? trimLine : null,
                held: held && { from: held.from, lo: held.lo, count: held.count, marks: () => v1EdgeMarks.current(), onMove: moveHeld, onClear: () => setHoldAt(null) },
                busLines: { dub: mix.sound?.dub?.line, original: mix.original ? mix.sound?.original?.line : undefined, onChange: (bus, line) => onMixChange({ ...mix, sound: { ...mix.sound, [bus]: { ...mix.sound?.[bus], line } } }) },
                endAt: trimmed ? trimNow.end : undefined,
                buses: onAudioTracksChange
                  ? {
                      list: [{ id: 'music', name: 'Music' }, { id: 'dub', name: 'the Dub bus' }, ...(mix.buses ?? [])],
                      onNew: (id) => {
                        const made = withNewBus(mix);
                        if (made) onAudioTracksChange(audioTracks.map((t) => (t.id === id ? { ...t, bus: made.id } : t)), made.mix);
                      },
                    }
                  : null,
                sourceOver: whole && onArrangeV1 && duration > 0 && !blade
                  ? (laneClock) => <V1SoundEdges clock={laneClock} pieces={pieces} source={duration} marks={() => v1EdgeMarks.current()} onEdit={(next, by, asked) => v1Sound.current.edit(next, by, asked)} onReset={(n) => v1Sound.current.reset(n)} />
                  : undefined,
                onPicked: onDubPicked, actions: dubActions,
                mediaFile: (id) => media.find((item) => item.id === id)?.file ??
                  inserts.find((clip) => 'on:' + mediaKey(clip.file) === id)?.file,
                clipLook: { value: laneView, options: LANE_VIEWS, onChange: (id) => setLaneView(id as LaneView) },
                corner: { length: total, rate: playbackRate, back: shuttleShown?.dir === -1 ? shuttleShown.speed : 0 }, onMarquee: (keys, additive) => groupApi.current.marquee(keys, additive),
                wholePicked,
                // Its sound where it plays, which a J or L cut takes apart from the picture.
                pickedV1: v1PickNow && (soundSpans(pieces)[pieces.findIndex((p) => Math.abs(p.start - v1PickNow.start) < 1e-3)] ?? v1PickNow),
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
            </CrashGuard>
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
              const target = shown === 'text' && pickedText ? textsPicked : shown === 'caption' && picked >= 0 && !everyCaption ? captionsPicked : null;
              const add: MenuItem =
                kind === 'motion'
                  ? { label: target ? `Add to ${target}` : `Add to all ${cues.length} captions`, icon: Plus, on: () => el.click() }
                  : kind === 'clipfx'
                    ? { label: clipForFx ? `Add to ${clipForFx.file.name}` : 'Add to a clip', icon: Plus, on: () => el.click() }
                  : kind === 'style'
                    ? { label: shown === 'caption' && picked >= 0 && !everyCaption ? `Use on ${captionsPicked}` : 'Use on every caption', icon: Plus, on: () => el.click() }
                    : kind === 'transition'
                      ? { label: 'Add on the cut at the playhead', icon: Plus, on: () => el.click() }
                      : kind === 'join'
                        ? { label: 'Add on the cut at the playhead', icon: Plus, on: () => el.click() }
                      : kind === 'cutfx'
                        ? { label: 'Add on the V1 cut at the playhead', icon: Plus, on: () => el.click() }
                        : { label: 'Add at the playhead', icon: Plus, on: () => el.click() };
              const more: MenuItem[] = [
                ...(kind === 'motion' && target ? [{ label: `Add to all ${cues.length} captions`, icon: Subtitles, on: () => applyMotionToAll(id), disabled: cues.length === 0 }] : []),
                ...(kind === 'icon' && besideText ? [{ label: `Add beside “${besideText.text.replace(/\n/g, ' / ')}”`, icon: Type, on: () => {
                  const [iconId, look] = id.split(':');
                  const found = icons?.find((i) => i.id === iconId);
                  if (found) addIcon(libraryIcon(found, look === 'filled' ? 'filled' : 'line'), clock.currentTime, besideText);
                } }] : []),
                ...(kind === 'cutfx' || kind === 'join' ? [{ label: 'Add on every V1 cut', icon: Scissors, on: () => el.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })) }] : []),
              ];
              const own = kind === 'title' ? keptOfTitle(id) : undefined;
              const ownJoin = kind === 'join' ? transitionsNow().find((m) => m.id === id) : undefined;
              const groups: MenuItem[][] = [
                [add, ...more],
                ...(ownJoin ? [[{ label: 'Delete it for good', icon: Trash2, danger: true, on: () => void deleteEffect(ownJoin.id).then(() => setEditNote(`“${ownJoin.name}” is deleted. Cuts that have it keep it.`), () => setEditNote('It could not be deleted. Try again.')) }]] : []),
                ...(own ? [[{ label: 'Delete it for good', icon: Trash2, danger: true, on: () => void deleteMotion(own.id).then(() => setEditNote(`“${own.name}” is deleted. Titles made from it stay.`), () => setEditNote('It could not be deleted. Try again.')) }]] : []),
              ];
              return <PopupMenu x={cardMenu.x} y={cardMenu.y} title={el.title.split('\n')[0] || 'Card'} label="Library card: menu" groups={groups} onClose={() => setCardMenu(null)} />;
            })()}
            {laneMenu && (() => {
              const built = laneMenuOf(laneMenu);
              return built ? <PopupMenu x={laneMenu.x} y={laneMenu.y} title={built.title} label={`${built.title}: menu`} groups={laneMenu.sight?.length ? [laneMenu.sight, ...built.groups] : built.groups} onClose={() => setLaneMenu(null)} /> : null;
            })()}
            {cutMenu && (() => {
              const here = cutFx.find((fx) => Math.abs(fx.at - cutMenu.at) <= 0.02);
              const now = here?.kind ?? null;
              const put = (kind: CutFxKind | null) => onCutFxChange?.(setCutFx(cutFx, cutMenu.at, kind));
              const groups: MenuItem[][] = [
                ...(onCutFxChange ? [[{ label: 'Cut', on: () => put(null), checked: now === null }, ...CUT_FX.map((k) => ({ label: k.label, on: () => put(k.kind), checked: now === k.kind })), ...(here?.join ? [{ label: cutFxName(here), on: () => undefined, checked: true }] : [])]] : []),
                ...(onArrangeV1 ? [[{ label: 'Trim this cut', icon: TrimIcon, shortcut: 'T', on: () => void openTrim.current({ track: 1, at: cutMenu.at }) }]] : []),
                [{ label: 'Join the two pieces', icon: Link2, on: () => v1Ops.current.join(cutMenu.at) }],
              ];
              return <PopupMenu x={cutMenu.x} y={cutMenu.y} title={`V1 cut · ${formatTimecode(cutMenu.at)}`} label="V1 cut: menu" groups={groups} onClose={() => setCutMenu(null)} />;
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
            {panels.mix || soundPage ? soundMixer : <MainMeter onOpen={() => showPanel('mix', true)} />}
          </section>
          </div>
        </div>
        {tall.inspector && detachedInspector.render(inspectorAside)}
      </div>
      <StatusBar
        name={projectName}
        language={targetLanguage}
        size={outSize}
        kept={trimmed ? { trim: trimNow, whole: length, seconds: keptLength + leadIn, ...captionsOutsideTrim(heldCues, trimNow) } : null}
        onKeepWhole={() => onTrimChange(null)}
        snap={snap}
        saveState={saveState}
        saveMessage={saveMessage}
        onRetrySave={onRetrySave}
        note={editNote || insertLane.status}
        notice={saveNotice}
        ai={aiProject}
        onSeek={onSeek}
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
  /** What In/Out and V1's cuts keep of the `whole` seconds, how long the MP4 is with it, and the captions it leaves out or cuts; null with nothing cut. */
  kept: { trim: VideoTrim; whole: number; seconds: number; out: number; cut: number } | null;
  onKeepWhole: () => void;
  snap: boolean;
  saveState?: SaveState;
  /** Captions read faster than the limit (Mock C: here, not over the caption list); a click opens Captions. */
  fast: number;
  maxCps: number;
  onFast: () => void;
  /** What an edit did or could not do, for a moment. */
  note: string;
  /** What the last sync had to drop: there until the next edit, so not over an AI app's line. */
  notice?: string;
  /** Why the dub is not saved, and the way to try again. */
  saveMessage?: string;
  onRetrySave?: () => void;
  /** The project an AI app may be at work on: its line takes the file's place here while it is. */
  ai?: BatchJob;
  onSeek: (t: number) => void;
}> = ({ name, language, size, kept, onKeepWhole, snap, saveState = 'saved', fast, maxCps, onFast, note, notice, saveMessage, onRetrySave, ai, onSeek }) => {
  const fps = useTimecodeFps();
  const told = useToldSave(saveState);
  const aiOn = useAiBarOn(ai?.id);
  /** What is said here in the bar's middle: a fault until it is over, then what the last edit did. */
  const said = told === 'error' ? <SaveFault message={saveMessage} onRetry={onRetrySave} /> : note || (notice && !aiOn) ? <span className="min-w-0 truncate text-slate-50" title={note || notice}>{note || notice}</span> : null;
  return (
    <footer data-status-bar="" className={`relative z-50 h-[28px] shrink-0 flex items-center gap-4 px-3 border-t border-black text-[10.5px] text-slate-500 whitespace-nowrap ${told === 'error' ? 'bg-rose-900' : aiOn ? 'bg-[#2b211f]' : 'bg-slate-950'}`}>
      {ai && <AiBar job={ai} onSeek={onSeek} note={said} />}
      {!aiOn && (
        <>
          <span className="truncate min-w-0 max-w-[24ch] text-slate-400" title={name}>
            {name} <span className="text-slate-600">·</span> {language} dub
          </span>
          <span className="font-mono tabular-nums">
            {size ? `${size.width}×${size.height}` : '—'} · {fpsLabel(fps)} fps
          </span>
        </>
      )}
      {kept && (
        // Beside an AI app's line where the window has the room for both
        <span className={aiOn ? 'hidden min-[1500px]:flex shrink-0 items-center gap-4' : 'contents'}>
          <span className="font-mono tabular-nums" title="How long the MP4 is, with In/Out and V1's cut-out pieces left out">
            MP4 {formatTimecode(kept.seconds)}
          </span>
          {/* What is kept, and what that does to the captions: here and not in the app's bar, where it ran over the steps (2026-12-23) */}
          <span className="flex items-center gap-1 text-amber-200" title="The stretch of the video the MP4 keeps">
            <Scissors className="w-3 h-3 text-amber-300" aria-hidden="true" />
            <span className="font-mono tabular-nums">
              {kept.trim.start > 0.001 || kept.trim.end < kept.whole - 0.001 ? `${formatCaptionTime(kept.trim.start)} – ${formatCaptionTime(kept.trim.end)}` : 'V1'}
              {kept.trim.removed?.length ? ` · ${kept.trim.removed.length} cut out` : kept.trim.splits?.length ? ` · ${kept.trim.splits.length} cut${kept.trim.splits.length === 1 ? '' : 's'}` : ''}
            </span>
            <button
              type="button"
              onClick={onKeepWhole}
              title={kept.trim.splits?.length ? 'Keep the whole video again: the ends, and every V1 cut and cut-out piece' : 'Keep the whole video again (Alt + X)'}
              aria-label="Keep the whole video"
              className="w-[18px] h-[18px] rounded flex items-center justify-center text-amber-200/70 hover:text-white hover:bg-amber-400/20 cursor-default"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
          {(kept.out > 0 || kept.cut > 0) && (
            <span className="text-amber-300" title="Captions outside the kept stretch are left out of the MP4; ones across its edge are cut there.">
              {kept.out > 0 && `${kept.out} caption${kept.out === 1 ? '' : 's'} left out`}
              {kept.out > 0 && kept.cut > 0 && ' · '}
              {kept.cut > 0 && `${kept.cut} ${kept.out > 0 ? '' : `caption${kept.cut === 1 ? '' : 's'} `}cut at the edge`}
            </span>
          )}
        </span>
      )}
      {/* Always here, empty or not: what comes and goes in it moves nothing on either side */}
      {!aiOn && <span role="status" className="flex-1 min-w-0 flex text-[12px]">{said}</span>}
      {fast > 0 && (
        <button type="button" onClick={onFast} title={`Captions with more than ${maxCps} characters a second are hard to read · click to see them`} className="text-amber-300 hover:text-amber-200 cursor-default">
          {fast} too fast
        </button>
      )}
      <span className={snap ? 'text-slate-400' : 'text-slate-600'} title="Snap (N)">
        Snap {snap ? 'on' : 'off'}
      </span>
      <SaveSlot told={told} message={saveMessage} onRetry={onRetrySave} />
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
    const move = (ev: PointerEvent) => heardSeek(() => onSeek(timeAt(el, ev.clientX)));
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
  const [draft, setDraftState] = useState<string | null>(null);
  // Read on leaving the box: a word finished by leaving it, or an Esc just before, is not drawn yet.
  const draftRef = useRef<string | null>(null);
  const setDraft = (value: string | null) => {
    draftRef.current = value;
    setDraftState(value);
  };
  const text = draft ?? cue.text;
  const area = useRef<HTMLTextAreaElement>(null);
  const save = (value = draftRef.current ?? cue.text) => {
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
          onChange={(value) => {
            setDraft(value);
            // A word's spelling that lands after the box was left is saved at once, as leaving it saves.
            if (document.activeElement !== area.current) save();
          }}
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

/** AI tools › Generate: a new picture or video at the playhead, and the pictures its look comes from. */
const GeneratePage: React.FC<{ onAdd: () => void; playhead: number; /** Pictures and videos being made now. */ making: number; director: { available: boolean; boardOpen: boolean; toggleBoard: () => void; board: { refs: unknown[] } } }> = ({ onAdd, playhead, making, director }) => (
  <div className="flex flex-col gap-3 text-[12px]">
    <button
      type="button"
      onClick={onAdd}
      title="A box on the timeline: say what to make there (Shift + G, or double-click an empty spot on a video track)"
      className="h-8 rounded-md bg-indigo-500 hover:bg-indigo-400 font-semibold text-white flex items-center justify-center gap-1.5 cursor-default"
    >
      <Plus className="w-3.5 h-3.5" /> Generate at {formatTimecode(playhead)}
    </button>
    <p className="text-[11px] leading-relaxed text-slate-400">Puts a box on the timeline, where you say what picture or video to make. It lands there when it is ready.</p>
    {making > 0 && (
      <p role="status" className="flex items-center gap-1.5 text-[11px] text-indigo-200">
        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> {making} being made
      </p>
    )}
    {director.available && (
      <button
        type="button"
        aria-pressed={director.boardOpen}
        onClick={director.toggleBoard}
        title="Reference pictures: every new picture takes their look, the things in them, or the very screen"
        className="h-8 px-2.5 rounded-md border border-edge text-slate-200 hover:bg-white/5 flex items-center gap-2 cursor-default"
      >
        <Palette className="w-3.5 h-3.5 text-slate-400" />
        <span className="flex-1 text-left">Reference pictures</span>
        <span className="text-[11px] text-slate-400 tabular-nums">{director.board.refs.length || 'none'}</span>
      </button>
    )}
    <p className="text-[11px] leading-relaxed text-slate-400">To make a clip again in the dub's language, right-click it on the timeline.</p>
  </div>
);


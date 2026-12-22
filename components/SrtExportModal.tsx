import { EXPORT_SIZE, useExportSide } from './ExportNav';
import React, { useState, useMemo, useEffect, useLayoutEffect, useRef } from 'react';
import { ArchiveSaveTo } from './ArchiveSaveTo';
import { saveToArchive } from '../services/archive';
import { X, Download, Copy, Check, Captions, Play, Pause, Pencil, RotateCcw, FileText, ChevronDown, Loader2, RefreshCw, AlertTriangle } from 'lucide-react';
import { AudioSegment, EditedSubtitle, SubtitleEdit } from '../types';
import {
  SrtOptions,
  DEFAULT_SRT_OPTIONS,
  SRT_PRESETS,
  loadSrtOptions,
  presetIdFor,
  withLineCount,
  generateSrtContent,
  srtToVtt,
  downloadFile,
  SubtitleExportChoice,
  SubtitleTiming,
  DEFAULT_SUBTITLE_EXPORT_CHOICE,
  resolveSubtitleTiming,
  buildSubtitleSegments,
  measuredSubtitleWords,
  subtitleFileLabel,
  generateTargetLanguageScript,
  TargetScriptFormat,
  SUBTITLE_FRAME_RATES,
  frameTiming,
  retimeSrt,
  saveSrtOptions,
} from '../services/srtService';
import { Select } from './Select';
import { SrtPresetLibrary } from './SrtPresetLibrary';
import { DEFAULT_MAX_CPS, cuesForExport, editedSrt, fingerprint, subtitleEditKey, subtitlesAsScript } from '../services/subtitleEdits';
import { SubtitleEditor, loadMaxCps, saveMaxCps } from './SubtitleEditor';
import { DUB_TIMING_LIMIT_MS, useDubWordTimings } from '../services/dubSubtitleTiming';
import type { VoiceWord } from '../services/voiceWords';
import type { VoiceWordsStatus } from '../services/useVoiceWords';
import { PageScrollLock } from './usePageScrollLock';
import type { ReviewVideo } from './ReviewVideoPanel';
import { useWindowRows, type WindowRows } from './useWindowRows';
import { createFollowState, followClock, seekLanded } from '../services/videoFollow';

/** Short names for the presets, which carry long ones for elsewhere. */
const PRESET_LABELS: Record<string, string> = {
  shorts_viral: 'Short-form',
  dynamic_5words: 'One line',
  youtube_standard: 'YouTube',
  broadcast_netflix: 'Broadcast',
  three_lines: 'Three lines',
};

const footerGhost =
  'h-[38px] px-3 flex items-center gap-1.5 rounded-[10px] border border-edge bg-slate-950/60 hover:bg-slate-800 text-[12.5px] font-medium text-slate-200 disabled:opacity-40 cursor-default';

/** "00:00:56,400" -> 56.4 */
const parseStamp = (stamp: string) => {
  const m = /(\d+):(\d+):(\d+)[,.](\d+)/.exec(stamp);
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000 : 0;
};

/** 56.4 -> "00:00:56,400" */
const srtStamp = (seconds: number) => {
  const t = Math.max(0, seconds);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = Math.floor(t % 60);
  const ms = Math.round((t % 1) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
};

/** Splits generated .srt text back into cues for the preview list. */
const parseSrt = (srt: string) =>
  srt
    .split(/\r?\n\s*\r?\n/)
    .map((block) => block.trim().split(/\r?\n/))
    .filter((lines) => lines.length >= 3 && lines[1].includes('-->'))
    .map((lines) => {
      const [a, b] = lines[1].split('-->');
      return { index: Number(lines[0]) || 0, start: parseStamp(a), end: parseStamp(b), lines: lines.slice(2) };
    });

interface SrtExportModalProps {
  isOpen: boolean;
  /** The project's lead-in: subtitles timed to the dub come out this many seconds later, as the MP4 does. */
  leadIn?: number;
  /** Video edit's cut of the original: a synced file keeps only that stretch, like the MP4. */
  cut?: { start: number; end: number } | null;
  onClose: () => void;
  segments: AudioSegment[];
  targetLanguage: string;
  /** The project's name, which saved files start with: "talk - Hindi synced.srt". */
  fileStem?: string;
  initialOptions?: SrtOptions;
  onOptionsChange?: (options: SrtOptions) => void;
  synthAudioDuration?: number;
  hasSynthAudio?: boolean;
  /** The cues where Sync placed them, once the dub is synced: timing that matches the synced dub exactly. */
  syncedSegments?: AudioSegment[];
  /** The synced dub's words where they are heard (services/voiceWords.ts), and whether they are still being found: synced subtitles are cut on them. */
  voice?: { words: Map<string, (VoiceWord | null)[]> | null; status: VoiceWordsStatus; error?: string | null; retry?: () => void } | null;
  /** The saved language and timing, shown on the Export subtitles button. */
  exportChoice?: SubtitleExportChoice;
  onExportChoiceChange?: (choice: SubtitleExportChoice) => void;
  /** What each timing is heard against: the original, the synced dub, the dub. Missing ones can't be played. */
  audio?: { original?: Blob | null; synced?: string | null; dubbed?: string | null };
  /** True when the script changed since the last Sync: the synced timing is out of date until Sync runs again. */
  syncStale?: boolean;
  /** Subtitles edited by hand, by track and timing; they replace the automatic cuts for that export. */
  subtitleEdits?: Record<string, SubtitleEdit> | null;
  /** Saves one export's edited subtitles, or drops them (null) to go back to the automatic cuts. */
  onSubtitleEditChange?: (key: string, edit: SubtitleEdit | null) => void;
  /** The project's video: the preview shows the subtitles on it, in its own shape. */
  video?: ReviewVideo | null;
}

/** The preview's shape: the video's own, or one picked for where the subtitles will go. */
type PictureShape = 'own' | '16:9' | '9:16' | '1:1';
const PICTURE_SHAPES: { id: PictureShape; label: string; title: string }[] = [
  { id: 'own', label: "Video's own", title: 'The shape of the uploaded video' },
  { id: '16:9', label: '16:9', title: 'Landscape: YouTube' },
  { id: '9:16', label: '9:16', title: 'Reel: Shorts, Reels, TikTok' },
  { id: '1:1', label: '1:1', title: 'Square' },
];
const SHAPE_ASPECT: Record<Exclude<PictureShape, 'own'>, number> = { '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1 };
const PICTURE_KEY = 'dhvani_srt_picture';
const loadPictureShape = (): PictureShape => {
  try {
    const saved = localStorage.getItem(PICTURE_KEY);
    if (saved && PICTURE_SHAPES.some((p) => p.id === saved)) return saved as PictureShape;
  } catch {}
  return 'own';
};

const SCRIPT_FORMATS: { id: TargetScriptFormat; label: string; hint: string }[] = [
  { id: 'dialogue', label: 'Dialogue (TXT)', hint: 'The subtitles’ text only, for reading' },
  { id: 'timecoded', label: 'Timecoded (TXT)', hint: 'Each subtitle with its time' },
  { id: 'csv', label: 'Spreadsheet (CSV)', hint: 'For Excel or Google Sheets' },
];

function PreviewCaption({ lines, pictureAspect }: { lines: string[]; pictureAspect: number }) {
  const captionRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const caption = captionRef.current;
    const picture = caption?.parentElement;
    if (!caption || !picture) return;

    const fit = () => {
      const room = picture.clientWidth * 0.9;
      const width = caption.offsetWidth;
      caption.style.scale = width > room ? String(room / width) : '';
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(caption);
    observer.observe(picture);
    return () => observer.disconnect();
  }, []);

  return (
    <span
      ref={captionRef}
      className="absolute left-1/2 bottom-[7%] -translate-x-1/2 w-max origin-bottom whitespace-nowrap text-center leading-snug text-white bg-black/60 px-[0.5em] py-[0.15em] rounded"
      // Size to the picture: a reel by its width, a landscape by its height.
      style={{ fontSize: `max(10px, min(calc(0.036 * min(100cqh, 100cqw / ${pictureAspect})), calc(0.05 * min(100cqw, ${pictureAspect * 100}cqh))))` }}
    >
      {lines.map((line, i) => <span key={i} className="block">{line}</span>)}
    </span>
  );
}

export const SrtExportModal: React.FC<SrtExportModalProps> = ({
  isOpen,
  leadIn = 0,
  cut = null,
  onClose,
  segments,
  targetLanguage,
  fileStem,
  initialOptions,
  onOptionsChange,
  synthAudioDuration = 0,
  hasSynthAudio = false,
  syncedSegments,
  voice,
  exportChoice = DEFAULT_SUBTITLE_EXPORT_CHOICE,
  onExportChoiceChange,
  audio,
  syncStale = false,
  subtitleEdits,
  onSubtitleEditChange,
  video = null,
}) => {
  const [options, setOptions] = useState<SrtOptions>(() => loadSrtOptions(initialOptions || DEFAULT_SRT_OPTIONS));

  const [activePresetId, setActivePresetId] = useState<string>(() => presetIdFor(options));
  const [copied, setCopied] = useState<boolean>(false);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [activeTab, setActiveTab] = useState<'srt' | 'vtt'>('srt');
  /*
   * What the subtitles are timed to. Saved, so the Export subtitles button
   * shows what this modal last used. A saved timing this project lacks falls
   * back to the most exact one it has. The text is always the dub's language:
   * there are no original-language subtitles.
   */
  const hasSynced = Boolean(syncedSegments && syncedSegments.length > 0);
  const scriptTrack = 'target' as const;
  const syncMode = resolveSubtitleTiming(exportChoice.timing, hasSynced, hasSynthAudio);
  const setSyncMode = (timing: SubtitleTiming) => onExportChoiceChange?.({ track: scriptTrack, timing });

  /*
   * The player: the subtitles are heard against what they are timed to, so
   * the frame shows each one as it is said. Its own audio, paused on close.
   */
  const audioRef = useRef<HTMLAudioElement>(null);
  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!isOpen || !audio?.original) return setOriginalUrl(null);
    const url = URL.createObjectURL(audio.original);
    setOriginalUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [isOpen, audio?.original]);
  const playUrl = (syncMode === 'synced' ? audio?.synced : syncMode === 'dubbed' ? audio?.dubbed : originalUrl) || null;
  const listRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  /** The automatic subtitles' list while it is shown (not editing), for playback to scroll to a row not drawn. */
  const previewList = useRef<{ cues: { start: number; end: number }[]; rows: WindowRows } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [playTime, setPlayTime] = useState(0);
  const [playDuration, setPlayDuration] = useState(0);
  /*
   * The picture: the project's video in its own shape (reel or landscape),
   * or a shape picked by hand. The video follows the audio's clock; the dub's
   * own clock (The dub) doesn't match the video's, so that shows a plain frame.
   */
  const videoRef = useRef<HTMLVideoElement>(null);
  /** How the picture keeps to the sound: a touch faster or slower for small drift, a seek for a jump, as the Review player does. */
  const followState = useRef(createFollowState());
  const [pictureShape, setPictureShapeState] = useState<PictureShape>(loadPictureShape);
  const setPictureShape = (shape: PictureShape) => {
    setPictureShapeState(shape);
    try {
      localStorage.setItem(PICTURE_KEY, shape);
    } catch {}
  };
  const [videoAspect, setVideoAspect] = useState<number | null>(null);
  useEffect(() => setVideoAspect(null), [video?.url]);
  const showVideo = Boolean(video?.url) && syncMode !== 'dubbed';
  const pictureAspect = pictureShape === 'own' ? (videoAspect ?? 16 / 9) : SHAPE_ASPECT[pictureShape];
  useEffect(() => {
    followState.current = createFollowState();
  }, [video?.url]);
  useEffect(() => {
    const v = videoRef.current;
    if (!v || v.readyState < 1) return;
    if (playing && v.paused) v.play().catch(() => {});
    if (!playing && !v.paused) v.pause();
    // Up to a quarter second off was let be before (2026-12-07): the lips now stay on the sound, within a frame or so.
    followClock(v, Math.min(playTime, v.duration || playTime), playing, audioRef.current?.playbackRate || 1, followState.current, performance.now(), v.duration || Number.POSITIVE_INFINITY);
  }, [playTime, playing, showVideo]);
  useEffect(() => {
    setPlaying(false);
    setPlayTime(0);
  }, [playUrl]);
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let heard: Element | null = null;
    const tick = () => {
      const time = audioRef.current?.currentTime ?? 0;
      setPlayTime(time);
      // Keeps the subtitle being said in view in the list.
      const row = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-start]') ?? [])].find(
        (el) => time >= Number(el.dataset.start) && time < Number(el.dataset.end)
      );
      // Only the rows in view are drawn: one being said further on is scrolled to, and found next frame.
      const preview = previewList.current;
      if (!row && preview) {
        const at = preview.cues.findIndex((c) => time >= c.start && time < c.end);
        if (at >= 0 && !preview.rows.isDrawn(at)) preview.rows.scrollToRow(at, 'center');
      }
      // Scrolls whichever holds the list (the list itself, or the dialog on a
      // wide screen) and leaves the frame where it is, over the list.
      const list = listRef.current;
      if (list && row && row !== heard) {
        const scroller = list.scrollHeight > list.clientHeight + 1 ? list : list.closest<HTMLElement>('[data-scroller]');
        const frameBox = scroller === list ? null : frameRef.current;
        if (scroller) {
          const box = scroller.getBoundingClientRect();
          const top = frameBox && getComputedStyle(frameBox).position === 'sticky' ? frameBox.getBoundingClientRect().bottom : box.top;
          const at = row.getBoundingClientRect();
          if (at.top < top || at.bottom > box.bottom) scroller.scrollTop += at.top - (top + (box.bottom - top - at.height) / 2);
        }
      }
      heard = row ?? heard;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);
  // Closing the modal, or changing what it plays, stops the old audio.
  useEffect(() => {
    const el = audioRef.current;
    return () => el?.pause();
  }, [playUrl, isOpen]);
  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) el.play().catch(console.warn);
    else el.pause();
  };
  const seekTo = (seconds: number) => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, seconds);
    setPlayTime(el.currentTime);
  };

  // Space plays this window's own audio, not the timeline behind it; a box being typed in keeps its space.
  const toggleRef = useRef(togglePlay);
  toggleRef.current = togglePlay;
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.closest('button, input, textarea, select') || t.isContentEditable)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      toggleRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen]);

  // Sync state if initialOptions changes
  useEffect(() => {
    if (initialOptions) {
      setOptions(initialOptions);
    }
  }, [initialOptions]);

  // Save to localStorage & notify parent
  const handleUpdateOptions = (newOptions: SrtOptions, presetId: string = 'custom') => {
    setOptions(newOptions);
    setActivePresetId(presetId);
    saveSrtOptions(newOptions);
    if (onOptionsChange) {
      onOptionsChange(newOptions);
    }
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = SRT_PRESETS.find((p) => p.id === presetId);
    if (preset) {
      // A preset sets how subtitles are cut; the punctuation and speaker-name switches stay as you left them.
      handleUpdateOptions(
        { ...preset.options, includePunctuation: options.includePunctuation, removeSpeakerLabel: options.removeSpeakerLabel },
        preset.id
      );
    }
  };

  /** Reading speed limit for the Edit list's marks; not an SRT option, so kept on its own. */
  const [maxCps, setMaxCps] = useState(loadMaxCps);
  const handleResetDefaults = () => {
    handleUpdateOptions({ ...DEFAULT_SRT_OPTIONS }, presetIdFor(DEFAULT_SRT_OPTIONS));
    setMaxCps(saveMaxCps(DEFAULT_MAX_CPS));
  };

  /* Dub timings cut on the dub's own words, once ElevenLabs has placed them in the dub. */
  const dubAudioUrl = syncMode === 'synced' ? audio?.synced : syncMode === 'dubbed' ? audio?.dubbed : null;
  // The synced dub's words come from the project (each take lined up once); only the unsynced dub is lined up here.
  const onVoice = syncMode === 'synced' && Boolean(voice);
  const {
    timings: dubWordTimings,
    loading: aligningMix,
    status: mixTimingStatus,
    reason: dubTimingFailure,
    message: mixTimingMessage,
    startedAt: dubTimingStartedAt,
    retry: retryDubTiming,
    stop: stopDubTiming,
  } = useDubWordTimings(dubAudioUrl, syncMode === 'synced' ? syncedSegments ?? [] : segments, isOpen && syncMode !== 'original' && !onVoice);
  const aligningDub = onVoice ? voice?.status === 'timing' : aligningMix;
  const dubTimingStatus = onVoice ? voice?.status ?? 'idle' : mixTimingStatus;
  /** What the server or ElevenLabs said when timing failed, so the cause is plain (no credits, a key without access, no network). */
  const dubTimingMessage = onVoice ? voice?.error ?? null : mixTimingMessage ?? null;
  const retryTiming = onVoice ? voice?.retry : retryDubTiming;

  /** Seconds the dub timing has been running, so a request that hangs shows it. */
  const [timingSeconds, setTimingSeconds] = useState(0);
  useEffect(() => {
    if (!aligningDub) return setTimingSeconds(0);
    const tick = () => setTimingSeconds(Math.max(0, Math.floor((Date.now() - dubTimingStartedAt) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [aligningDub, dubTimingStartedAt]);

  const processedSegments = useMemo(
    () =>
      buildSubtitleSegments({
        segments,
        syncedSegments,
        timing: syncMode,
        synthAudioDuration: hasSynthAudio ? synthAudioDuration : 0,
        options,
        dubWordTimings: onVoice ? null : dubWordTimings,
        voiceWords: onVoice ? voice?.words : null,
      }),
    [segments, syncedSegments, syncMode, hasSynthAudio, synthAudioDuration, options, dubWordTimings, onVoice, voice?.words]
  );

  /** Lines whose cues are not cut on measured ElevenLabs words. */
  const roughLineCount = useMemo(
    () =>
      processedSegments.filter((segment) => {
        const tokens = (segment.textTarget || segment.targetText || '').split(/\s+/).filter(Boolean).length;
        return tokens > 0 && tokens !== (segment.words?.length ?? 0);
      }).length,
    [processedSegments]
  );
  /** True when every exported cue boundary is a measured ElevenLabs word. */
  const hasExactTimings = processedSegments.length > 0 && roughLineCount === 0;

  // Generate real-time preview content
  const previewSrt = useMemo(() => {
    if (!processedSegments || processedSegments.length === 0) return '';
    return generateSrtContent(processedSegments, options);
  }, [processedSegments, options]);

  // Compute live statistics
  const previewStats = useMemo(() => {
    if (!previewSrt) return { cueCount: 0, totalWords: 0, avgWordsPerCue: 0 };
    const cues = previewSrt.split(/\n\n+/).filter(Boolean);
    const cueCount = cues.length;
    let totalWords = 0;
    cues.forEach((cue) => {
      const lines = cue.split('\n').slice(2); // Skip index & timestamps
      const words = lines.join(' ').split(/\s+/).filter(Boolean);
      totalWords += words.length;
    });
    const avgWordsPerCue = cueCount > 0 ? (totalWords / cueCount).toFixed(1) : '0';
    return { cueCount, totalWords, avgWordsPerCue };
  }, [previewSrt]);

  /*
   * Editing by hand: the subtitles on screen become a list of their own for
   * this track and timing. Exports format that list, and Back to automatic
   * cuts a new one from the dub.
   */
  const editKey = subtitleEditKey(scriptTrack, syncMode);
  const edit = subtitleEdits?.[editKey] ?? null;
  const autoCues = useMemo(() => parseSrt(previewSrt), [previewSrt]);
  // A 2-hour project has thousands of subtitles: only those in view are drawn.
  const previewRows = useWindowRows({
    scroller: listRef,
    count: isOpen && !edit ? autoCues.length : 0,
    estimate: (i) => Math.max(1, autoCues[i]?.lines.length ?? 1) * 19.25 + 17,
    data: autoCues,
  });
  previewList.current = isOpen && !edit ? { cues: autoCues, rows: previewRows } : null;
  // A row picked away from the view (Next, a seek) is scrolled to.
  useEffect(() => {
    if (!edit && !previewRows.isDrawn(previewIndex)) previewRows.scrollToRow(previewIndex, 'center');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewIndex]);
  /*
   * What hand edits are checked against: the cuts and words, not the frame
   * rate or gap, which only move times in the file and apply to edits too.
   */
  const editBasis = useMemo(() => {
    if (!edit) return '';
    const unframed = { ...options, frameRate: 0, minGapFrames: 0 };
    return fingerprint(options.frameRate || options.minGapFrames ? generateSrtContent(processedSegments, unframed) : previewSrt);
  }, [edit, options, processedSegments, previewSrt]);
  const editedSince = Boolean(edit && edit.basis !== editBasis);
  const keepPunctuation = options.includePunctuation !== false;
  const maxLines = Math.max(1, options.maxLinesPerCue || 1);
  const maxChars = Math.max(10, options.maxCharsPerLine || 25);
  /** What is being typed in a subtitle and shown live on the picture. */
  const [typing, setTyping] = useState<{ key: string; index: number; text: string } | null>(null);
  const exportCues = useMemo(() => {
    if (!edit) return null;
    const cues = typing?.key === editKey
      ? edit.cues.map((cue, i) => i === typing.index ? { ...cue, text: typing.text } : cue)
      : edit.cues;
    return cuesForExport(cues, keepPunctuation, frameTiming(options), { maxChars, maxLines });
  }, [edit, editKey, typing, keepPunctuation, maxChars, maxLines, options.frameRate, options.minGapFrames]);
  // Timed to the dub, they start after the lead-in as the MP4 and the DaVinci timeline do.
  const outSrt = useMemo(() => {
    const text = exportCues ? editedSrt(exportCues) : previewSrt;
    return syncMode === 'synced' ? retimeSrt(text, cut, leadIn) : text;
  }, [exportCues, previewSrt, syncMode, leadIn, cut]);
  const outVtt = useMemo(() => srtToVtt(outSrt), [outSrt]);
  const cues = useMemo(() => edit && exportCues
    ? edit.cues.map((c, i) => ({ index: i + 1, start: c.start, end: c.end, lines: exportCues[i].text.split('\n') }))
    : autoCues, [edit, exportCues, autoCues]);
  /** Undo and redo for this session's hand edits, one list per track and timing. */
  const [undoStack, setUndoStack] = useState<{ key: string; cues: EditedSubtitle[] }[]>([]);
  const [redoStack, setRedoStack] = useState<{ key: string; cues: EditedSubtitle[] }[]>([]);
  const saveEdit = (cues: EditedSubtitle[]) => {
    if (!edit) return;
    setUndoStack((stack) => [...stack, { key: editKey, cues: edit.cues }].slice(-100));
    // A new change ends the way forward, as in any editor.
    setRedoStack((stack) => stack.filter((u) => u.key !== editKey));
    onSubtitleEditChange?.(editKey, { ...edit, cues });
  };
  const undoEdit = () => {
    const lastAt = undoStack.map((u) => u.key).lastIndexOf(editKey);
    if (!edit || lastAt < 0) return;
    onSubtitleEditChange?.(editKey, { ...edit, cues: undoStack[lastAt].cues });
    setUndoStack((stack) => stack.filter((_, i) => i !== lastAt));
    setRedoStack((stack) => [...stack, { key: editKey, cues: edit.cues }].slice(-100));
  };
  const redoEdit = () => {
    const lastAt = redoStack.map((u) => u.key).lastIndexOf(editKey);
    if (!edit || lastAt < 0) return;
    onSubtitleEditChange?.(editKey, { ...edit, cues: redoStack[lastAt].cues });
    setRedoStack((stack) => stack.filter((_, i) => i !== lastAt));
    setUndoStack((stack) => [...stack, { key: editKey, cues: edit.cues }].slice(-100));
  };
  /** The word times the automatic cut used, so a split by hand lands on a said word. */
  const subtitleWords = useMemo(() => (edit ? measuredSubtitleWords(processedSegments, options) : []), [edit, processedSegments, options]);
  /** The row to put the cursor in once editing starts (a double-clicked subtitle). */
  const [editFocus, setEditFocus] = useState<number | null>(null);
  const startEditing = (focus: number | null = null) => {
    setEditFocus(focus);
    setUndoStack((stack) => stack.filter((u) => u.key !== editKey));
    setRedoStack((stack) => stack.filter((u) => u.key !== editKey));
    onSubtitleEditChange?.(editKey, {
      cues: autoCues.map((c) => {
        const text = c.lines.join('\n');
        return { start: c.start, end: c.end, text, auto: text };
      }),
      basis: fingerprint(options.frameRate || options.minGapFrames ? generateSrtContent(processedSegments, { ...options, frameRate: 0, minGapFrames: 0 }) : previewSrt),
    });
  };
  const [scriptMenuOpen, setScriptMenuOpen] = useState(false);
  const scriptMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!scriptMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!scriptMenuRef.current?.contains(e.target as Node)) setScriptMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [scriptMenuOpen]);
  const saveScript = (format: TargetScriptFormat) => {
    setScriptMenuOpen(false);
    const lines = subtitlesAsScript(exportCues ?? autoCues.map((c) => ({ start: c.start, end: c.end, text: c.lines.join('\n') })));
    if (lines.length === 0) return;
    const language = targetLanguage;
    const content = generateTargetLanguageScript(lines, language, format, `${language} subtitles`);
    const ext = format === 'csv' ? 'csv' : 'txt';
    downloadFile(content, `${filePrefix} script ${format}.${ext}`, format === 'csv' ? 'text/csv' : 'text/plain;charset=utf-8');
  };

  const handleCopy = () => {
    const activePreviewText = activeTab === 'srt' ? outSrt : outVtt;
    if (!activePreviewText) return;
    try {
      navigator.clipboard.writeText(activePreviewText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      console.warn('Copy failed', e);
    }
  };

  /** Names the file after the track actually being exported. */
  const exportLabel = subtitleFileLabel(targetLanguage, syncMode);
  /** "talk - hindi_synced": the project's name, then the track; "dhvani_hindi_synced_subtitles" when there is no project. */
  const filePrefix = fileStem ? `${fileStem} - ${exportLabel}` : `dhvani_${exportLabel}_subtitles`;

  const handleDownloadSrt = async () => {
    if (!outSrt) return;
    // While the project's archive is on, the SRT goes into its SRT_Transcript folder, named for Archives.
    try {
      if (await saveToArchive('subtitles', new Blob([outSrt], { type: 'text/srt;charset=utf-8' }))) {
        onClose();
        return;
      }
    } catch (err) {
      console.warn('Saving the subtitles to the archive failed:', err);
      return;
    }
    downloadFile(outSrt, `${filePrefix}.srt`, 'text/srt;charset=utf-8');
    onClose();
  };

  const handleDownloadVtt = () => {
    if (!outVtt.replace('WEBVTT', '').trim()) return;
    downloadFile(outVtt, `${filePrefix}.vtt`, 'text/vtt;charset=utf-8');
    onClose();
  };

  const side = useExportSide('srt');
  if (!isOpen) return null;

  const playLabel = syncMode === 'synced' ? 'synced dub' : syncMode === 'dubbed' ? 'dub' : 'original';

  const setOpt = (patch: Partial<SrtOptions>) => handleUpdateOptions({ ...options, ...patch });
  // While playing, the frame shows what is said now, and nothing between subtitles.
  const heardIndex = playing || playTime > 0 ? cues.findIndex((c) => playTime >= c.start && playTime < c.end) : -1;
  const following = playing || playTime > 0;
  const shown = following ? cues[heardIndex] : cues[Math.min(previewIndex, Math.max(0, cues.length - 1))];
  const activeRow = following ? heardIndex : previewIndex;

  const longest = cues.reduce((m, c) => Math.max(m, c.end - c.start), 0);
  const widest = cues.reduce((m, c) => Math.max(m, ...c.lines.map((l) => l.length)), 0);
  const trackName = targetLanguage;

  /** `wrap`: a long label may take two lines, for a row of choices in the narrow settings column. */
  const seg = (on: boolean, wrap = false) =>
    `flex-1 px-2.5 py-1.5 rounded-[7px] text-[12.5px] font-medium ${wrap ? 'leading-tight' : 'whitespace-nowrap'} transition-colors cursor-default disabled:opacity-40 disabled:cursor-not-allowed ${
      on ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
    }`;
  const segWrap = 'flex p-[3px] gap-0.5 rounded-[10px] bg-slate-950/60 border border-slate-700';
  const sw = (on: boolean) => (
    <span className={`relative w-[34px] h-5 rounded-full shrink-0 transition-colors ${on ? 'bg-indigo-500' : 'bg-slate-700'}`}>
      <span className={`absolute top-[3px] w-3.5 h-3.5 rounded-full bg-white transition-all ${on ? 'left-[17px]' : 'left-[3px]'}`} />
    </span>
  );

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start sm:items-center justify-center sm:p-6 bg-slate-950/80 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <PageScrollLock />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="srt-title"
        className={`w-full ${side ? `${EXPORT_SIZE} flex-row sm:rounded-[20px]` : 'max-w-[min(100rem,calc(100vw-3rem))] min-h-full sm:min-h-0 sm:my-auto sm:max-h-[calc(100vh-3rem)] md:h-[calc(100vh-3rem)] flex-col sm:rounded-[18px]'} flex bg-slate-900 border border-slate-700/80 shadow-2xl text-slate-100 overflow-hidden`}
      >
        {side}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        <div className="flex items-center gap-3.5 px-5 sm:px-6 py-4 border-b border-edge shrink-0">
          <div className="w-[38px] h-[38px] rounded-[10px] bg-slate-100 text-slate-950 flex items-center justify-center shrink-0" aria-hidden="true">
            <Captions className="w-[18px] h-[18px]" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="srt-title" className="text-lg font-semibold text-slate-100 leading-tight">
              Export subtitles
            </h2>
            <p className="text-[12.5px] text-slate-400 mt-0.5">
              How the {trackName} breaks into subtitles. Cuts land between measured words.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 flex items-center justify-center rounded-lg border border-edge text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors shrink-0 cursor-default"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* On a wide screen the window holds still: the settings and the frame stay put and only the subtitle list scrolls. */}
        {/* Beside Export's list there is no room for three columns: the frame goes over the subtitle list. */}
        <div data-scroller className={`flex-1 min-h-0 overflow-y-auto md:overflow-hidden grid md:grid-cols-[17.5rem_minmax(0,1fr)] md:grid-rows-[auto_minmax(0,1fr)]${side ? '' : ' lg:grid-cols-[17.5rem_minmax(0,1fr)_minmax(0,1.15fr)] lg:grid-rows-[minmax(0,1fr)]'}`}>
          {/* Controls */}
          <div className={`px-5 py-4 border-b md:border-b-0 md:border-r border-edge flex flex-col gap-4 min-w-0 md:min-h-0 md:overflow-y-auto custom-scrollbar md:row-span-2${side ? '' : ' lg:row-span-1'}`}>
            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-slate-400">Start from</span>
              <div className="flex flex-wrap gap-1.5">
                {SRT_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleApplyPreset(p.id)}
                    title={p.description}
                    className={`px-2.5 py-1 rounded-full border text-xs font-medium transition-colors cursor-default ${
                      activePresetId === p.id
                        ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-300'
                        : 'border-edge text-slate-400 hover:text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    {PRESET_LABELS[p.id] || p.name}
                  </button>
                ))}
              </div>
            </div>

            <SrtPresetLibrary
              options={options}
              maxCps={maxCps}
              onApply={(preset) => {
                const next = { ...DEFAULT_SRT_OPTIONS, ...preset.options };
                handleUpdateOptions(next, presetIdFor(next));
                if (preset.maxCps !== undefined) setMaxCps(saveMaxCps(preset.maxCps));
              }}
            />

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <span className="text-xs text-slate-400">Lines per subtitle</span>
                <div className={segWrap} role="group" aria-label="Lines per subtitle">
                  {[1, 2, 3].map((n) => (
                    <button key={n} type="button" aria-pressed={options.maxLinesPerCue === n} onClick={() => handleUpdateOptions(withLineCount(options, n))} title={`Up to ${n} ${n === 1 ? 'line' : 'lines'} a subtitle`} className={seg(options.maxLinesPerCue === n)}>
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="text-xs text-slate-400">Words per line</span>
                <div className="flex items-center h-[38px] rounded-[10px] border border-slate-700 bg-slate-950/60 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setOpt({ maxWordsPerLine: Math.max(1, options.maxWordsPerLine - 1) })}
                    className="w-9 h-full text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-default"
                    aria-label="Fewer words per line"
                  >
                    −
                  </button>
                  <span className="flex-1 text-center font-mono text-[13px] tabular-nums">{options.maxWordsPerLine}</span>
                  <button
                    type="button"
                    onClick={() => setOpt({ maxWordsPerLine: Math.min(15, options.maxWordsPerLine + 1) })}
                    className="w-9 h-full text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-default"
                    aria-label="More words per line"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            {[
              {
                id: 'srt-chars',
                label: 'Characters per line',
                hint: 'A hard limit. Longer lines move to the next subtitle.',
                value: options.maxCharsPerLine,
                min: 15,
                max: 50,
                step: 1,
                show: String(options.maxCharsPerLine),
                ends: ['15', '50'],
                set: (v: number) => setOpt({ maxCharsPerLine: v }),
              },
              {
                id: 'srt-duration',
                label: 'Longest time on screen',
                hint: 'A subtitle that would stay longer is split. Moves with Lines per subtitle unless you set it.',
                value: options.maxDurationSeconds,
                min: 1,
                max: 10,
                step: 0.1,
                show: `${options.maxDurationSeconds.toFixed(1)} s`,
                ends: ['1 s', '10 s'],
                set: (v: number) => setOpt({ maxDurationSeconds: v }),
              },
              {
                id: 'srt-cps',
                label: 'Reading speed limit',
                hint: 'Faster subtitles are marked when you edit them.',
                value: maxCps,
                min: 5,
                max: 40,
                step: 1,
                show: `${maxCps} cps`,
                ends: ['5 cps', '40 cps'],
                set: (v: number) => setMaxCps(saveMaxCps(v)),
              },
            ].map((s) => (
              <div key={s.id}>
                <div className="flex items-baseline justify-between">
                  <label htmlFor={s.id} className="text-[13px] font-semibold text-slate-100">
                    {s.label}
                  </label>
                  <span className="font-mono text-xs tabular-nums">{s.show}</span>
                </div>
                <p className="text-[11.5px] text-slate-400 mt-0.5 mb-2">{s.hint}</p>
                <input
                  id={s.id}
                  type="range"
                  min={s.min}
                  max={s.max}
                  step={s.step}
                  value={s.value}
                  onChange={(e) => s.set(Number(e.target.value))}
                  className="w-full accent-indigo-500 cursor-default"
                />
                <div className="flex justify-between text-[10.5px] text-slate-500 mt-0.5">
                  <span>{s.ends[0]}</span>
                  <span>{s.ends[1]}</span>
                </div>
              </div>
            ))}

            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-slate-400">Timed to</span>
              <div className={segWrap} role="group" aria-label="Timed to">
                <button type="button" aria-pressed={syncMode === 'original'} onClick={() => setSyncMode('original')} className={seg(syncMode === 'original', true)}>
                  Original speech
                </button>
                <button
                  type="button"
                  aria-pressed={syncMode === 'synced'}
                  onClick={() => setSyncMode('synced')}
                  disabled={!hasSynced}
                  title={hasSynced ? 'Where Sync placed each line: matches the synced dub exactly' : 'Available once the dub is synced'}
                  className={seg(syncMode === 'synced', true)}
                >
                  Synced dub
                </button>
                <button
                  type="button"
                  aria-pressed={syncMode === 'dubbed'}
                  onClick={() => setSyncMode('dubbed')}
                  disabled={!hasSynthAudio}
                  title={hasSynthAudio ? undefined : 'Available once there is a dub'}
                  className={seg(syncMode === 'dubbed', true)}
                >
                  The dub
                </button>
              </div>
            </div>

            {options.maxLinesPerCue > 1 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-xs text-slate-400">Line breaks</span>
                <div className={segWrap} role="group" aria-label="Line breaks">
                  <button
                    type="button"
                    aria-pressed={options.fillLines !== false}
                    onClick={() => setOpt({ fillLines: true })}
                    title={`Each subtitle is spread over its ${options.maxLinesPerCue} lines as evenly as its words allow`}
                    className={seg(options.fillLines !== false)}
                  >
                    Use all {options.maxLinesPerCue} lines
                  </button>
                  <button
                    type="button"
                    aria-pressed={options.fillLines === false}
                    onClick={() => setOpt({ fillLines: false })}
                    title="A new line only when the one before is full"
                    className={seg(options.fillLines === false)}
                  >
                    Only when full
                  </button>
                </div>
                <p className="text-[11.5px] text-slate-400">Each clause starts a line of its own.</p>
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-slate-400">Frame rate</span>
              <Select
                value={String(options.frameRate || 0)}
                onChange={(v) => setOpt({ frameRate: Number(v) })}
                ariaLabel="Frame rate"
                options={[
                  { value: '0', label: 'Off', description: 'Times to the millisecond' },
                  ...SUBTITLE_FRAME_RATES.map((fps) => ({ value: String(fps), label: `${fps} fps`, description: 'Every start and end on a frame' })),
                ]}
              />
              <span className="text-xs text-slate-400 mt-1.5">Gap between subtitles</span>
              <div className={segWrap} role="group" aria-label="Gap between subtitles">
                {[0, 2].map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={(options.minGapFrames || 0) === n}
                    onClick={() => setOpt({ minGapFrames: n })}
                    title={n ? 'Two frames clear between subtitles that would touch, as Netflix and broadcasters ask' : 'Subtitles said one after another touch'}
                    className={seg((options.minGapFrames || 0) === n)}
                  >
                    {n ? '2 frames' : 'None'}
                  </button>
                ))}
              </div>
              <p className="text-[11.5px] text-slate-400">Match the video's frame rate for DaVinci and Premiere.</p>
            </div>

            {[
              {
                label: 'Keep punctuation',
                hint: options.includePunctuation ? 'Keeps punctuation such as । , ? !. Pause ellipses are removed.' : 'Off: no mark at all, । ॥ , ? ! “ ” … — included. Marks you type by hand stay.',
                on: options.includePunctuation,
                toggle: () => setOpt({ includePunctuation: !options.includePunctuation }),
              },
              {
                label: 'Hide speaker names',
                hint: 'Drops “HOST:” and similar labels',
                on: Boolean(options.removeSpeakerLabel),
                toggle: () => setOpt({ removeSpeakerLabel: !options.removeSpeakerLabel }),
              },
            ].map((t) => (
              <button key={t.label} type="button" role="switch" aria-checked={t.on} onClick={t.toggle} className="flex items-center gap-3 text-left cursor-default">
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold text-slate-100">{t.label}</span>
                  <span className="block text-[11.5px] text-slate-400">{t.hint}</span>
                </span>
                {sw(t.on)}
              </button>
            ))}
          </div>

          {/* The player: on the right on a wide screen, above the list on a narrower one. */}
          <div
            ref={frameRef}
            className={`px-5 py-4 flex flex-col gap-3 min-w-0 md:min-h-0 border-b border-edge bg-[#0f1524] md:col-start-2 md:row-start-1${side ? '' : ' lg:border-b-0 lg:border-l lg:col-start-3'}`}
          >
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500">Preview</span>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Picture</span>
                <div className={segWrap} role="group" aria-label="Picture shape">
                  {PICTURE_SHAPES.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={pictureShape === p.id}
                      onClick={() => setPictureShape(p.id)}
                      title={p.id === 'own' && !video ? 'Add the video to see its own shape; until then 16:9' : p.title}
                      className={seg(pictureShape === p.id)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* The picture keeps its shape (reel or landscape) and fills the room it has; no bars beside it. */}
            <div className={`relative h-[16rem] md:h-[18rem] grid place-items-center [container-type:size]${side ? '' : ' lg:h-auto lg:flex-1 lg:min-h-0'}`}>
              <div
                className="relative overflow-hidden rounded-lg bg-[radial-gradient(120%_90%_at_30%_20%,#3a4660_0%,#1c2333_45%,#0d1119_100%)]"
                style={{ width: `min(100cqw, ${pictureAspect * 100}cqh)`, aspectRatio: String(pictureAspect) }}
              >
                {showVideo ? (
                  <video
                    key={video!.url}
                    ref={videoRef}
                    src={video!.url}
                    muted
                    playsInline
                    preload="auto"
                    disablePictureInPicture
                    aria-hidden="true"
                    className={`absolute inset-0 w-full h-full bg-black ${pictureShape === 'own' ? 'object-contain' : 'object-cover'}`}
                    onSeeked={() => seekLanded(followState.current)}
                    onLoadedMetadata={(e) => {
                      const v = e.currentTarget;
                      v.muted = true;
                      v.currentTime = Math.min(playTime, v.duration || playTime);
                      if (v.videoWidth && v.videoHeight) setVideoAspect(v.videoWidth / v.videoHeight);
                    }}
                  />
                ) : (
                  <span aria-hidden="true">
                    <span className="absolute left-1/2 bottom-0 -translate-x-1/2 w-[34%] h-[78%] rounded-t-[50%] bg-gradient-to-b from-[#5b4a3c] to-[#2b2622]" />
                    <span className="absolute left-1/2 top-[8%] -translate-x-1/2 w-[15%] aspect-square rounded-full bg-[#7a5f4a]" />
                  </span>
                )}
                <span className="absolute top-1.5 left-2 font-mono text-[10px] text-white/75 [text-shadow:0_1px_2px_rgba(0,0,0,0.8)]">
                  {following ? srtStamp(playTime) : shown ? srtStamp(shown.start) : '00:00:00,000'}
                </span>
                {shown?.lines[0] && (
                  <PreviewCaption lines={shown.lines} pictureAspect={pictureAspect} />
                )}
              </div>
            </div>
            {syncMode === 'dubbed' && video && (
              <p className="text-[11.5px] text-slate-500">The dub runs on its own clock, so the video isn't shown with it.</p>
            )}

            <div className="flex flex-col gap-2 shrink-0">
              {playUrl ? (
                <div className="flex items-center gap-2.5">
                  <audio
                    key={playUrl}
                    ref={audioRef}
                    src={playUrl}
                    preload="metadata"
                    onPlay={() => setPlaying(true)}
                    onPause={() => setPlaying(false)}
                    onEnded={() => setPlaying(false)}
                    onLoadedMetadata={(e) => setPlayDuration(e.currentTarget.duration || 0)}
                    onTimeUpdate={(e) => !playing && setPlayTime(e.currentTarget.currentTime)}
                  />
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={playing ? 'Pause' : `Play the ${playLabel}`}
                    title={playing ? 'Pause' : `Play the ${playLabel} with these subtitles`}
                    className="w-9 h-9 flex items-center justify-center rounded-full bg-slate-100 text-slate-950 hover:bg-white shrink-0 cursor-default"
                  >
                    {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={playDuration || 0}
                    step={0.01}
                    value={Math.min(playTime, playDuration || 0)}
                    onChange={(e) => seekTo(Number(e.target.value))}
                    aria-label={`Position in the ${playLabel}`}
                    className="flex-1 min-w-0 accent-indigo-500 cursor-default"
                  />
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                    {srtStamp(playTime).slice(3, 8)} / {srtStamp(playDuration).slice(3, 8)}
                  </span>
                </div>
              ) : (
                <p className="text-[11.5px] text-slate-500">Nothing to play for this timing yet.</p>
              )}
              {syncMode === 'synced' && syncStale && (
                <p className="text-[11.5px] text-amber-300" title="The script changed since the last Sync. Sync again for subtitles that match it.">
                  Script changed. Sync again to match.
                </p>
              )}
              </div>
          </div>

          {/* The subtitles: the middle column on a wide screen. */}
          <div className={`px-5 py-4 flex flex-col gap-3 min-w-0 md:min-h-0 bg-slate-950/40 md:col-start-2 md:row-start-2${side ? '' : ' lg:row-start-1'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500">Subtitles</span>
              <span className="text-[11.5px] text-slate-400">{edit ? 'Shift+Enter breaks a line · Enter makes a new subtitle' : onSubtitleEditChange ? 'Click to play from a subtitle · double-click to edit it' : playUrl ? 'Click a subtitle to play from it' : 'Click a subtitle to see it on the picture'}</span>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-400">
              <span>
                <span className="font-semibold text-slate-100 tabular-nums">{cues.length}</span> subtitles
              </span>
              <span>
                longest <span className="font-semibold text-slate-100 tabular-nums">{longest.toFixed(1)} s</span>
              </span>
              <span>
                widest <span className="font-semibold text-slate-100 tabular-nums">{widest}</span> chars
              </span>
              {aligningDub ? (
                <span className="flex items-center gap-1.5 text-slate-200" title="Timing to the dub's own words">
                  <Loader2 className="w-3.5 h-3.5 text-indigo-400 animate-spin" aria-hidden="true" />
                  Timing <span className="font-mono text-slate-400 tabular-nums">{timingSeconds} s</span>
                  {!onVoice && <button
                    type="button"
                    onClick={stopDubTiming}
                    title="Stop"
                    aria-label="Stop timing"
                    className="w-6 h-6 flex items-center justify-center rounded-md border border-slate-700 hover:bg-slate-800 text-slate-300 cursor-default"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>}
                </span>
              ) : hasExactTimings ? (
                <span className="flex items-center gap-1.5 text-emerald-300" title="Every cut on a measured word">
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  Exact timing
                  {dubTimingStatus === 'done' && !onVoice && (
                    <button
                      type="button"
                      onClick={retryDubTiming}
                      title="Time again"
                      aria-label="Time again to the dub's words"
                      className="w-6 h-6 flex items-center justify-center rounded-md border border-slate-700 hover:bg-slate-800 text-slate-300 cursor-default"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </span>
              ) : (
                (dubTimingStatus === 'failed' || dubTimingStatus === 'done') && (
                  <span
                    className="flex items-center gap-1.5 text-amber-300"
                    title={
                      dubTimingStatus === 'done'
                        ? `${roughLineCount} ${roughLineCount === 1 ? "line couldn't" : "lines couldn't"} be matched to the dub's words, so ${roughLineCount === 1 ? 'its times are' : 'their times are'} estimated`
                        : dubTimingFailure !== 'timeout' && dubTimingFailure !== 'stopped' && dubTimingFailure !== 'unaligned' && dubTimingMessage
                        ? `The dub couldn't be timed: ${dubTimingMessage.slice(0, 200)}`
                        : {
                            timeout: `Timing took longer than ${DUB_TIMING_LIMIT_MS / 1000} s, so these times are estimated`,
                            stopped: 'Stopped, so these times are estimated',
                            unaligned: "The dub couldn't be lined up with its script, so these times are estimated",
                            error: "The dub couldn't be timed, so these times are estimated",
                          }[dubTimingFailure ?? 'error']
                    }
                  >
                    <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                    Rough timing
                    {retryTiming && (
                      <button
                        type="button"
                        onClick={retryTiming}
                        title="Time the dub's words again"
                        className="h-6 px-2 flex items-center gap-1 rounded-md border border-slate-700 hover:bg-slate-800 text-[11.5px] text-slate-200 cursor-default"
                      >
                        <RefreshCw className="w-3 h-3" /> Retry
                      </button>
                    )}
                  </span>
                )
              )}
              {onSubtitleEditChange && (
                <span className="ml-auto flex items-center gap-2">
                  {edit ? (
                    // Edited by hand: the settings no longer cut these, so the way back is all that is shown.
                    <button
                      type="button"
                      onClick={() => onSubtitleEditChange(editKey, null)}
                      title="Edited by hand. Drop your edits and let the settings cut the subtitles again."
                      className="h-7 px-2.5 flex items-center gap-1.5 rounded-lg border border-edge hover:bg-slate-800 text-[11.5px] text-slate-300 cursor-default"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Back to automatic
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => startEditing()}
                      disabled={autoCues.length === 0 || aligningDub}
                      title={aligningDub ? 'Available once the subtitles are timed to the dub' : "Change a subtitle's words or times by hand"}
                      className="h-7 px-2.5 flex items-center gap-1.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-[11.5px] text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-default"
                    >
                      <Pencil className="w-3.5 h-3.5" /> Edit
                    </button>
                  )}
                </span>
              )}
            </div>

            {edit && editedSince && (
              <p className="text-[11.5px] text-amber-300">
                The dub or the settings changed since you edited these. Your edits are kept; Back to automatic cuts them again.
              </p>
            )}

            {edit ? (
              <SubtitleEditor
                cues={edit.cues}
                maxChars={maxChars}
                maxLines={maxLines}
                fillLines={options.fillLines !== false}
                maxCps={maxCps}
                language={targetLanguage}
                words={subtitleWords}
                activeRow={activeRow}
                onPick={(i, seek) => {
                  setPreviewIndex(i);
                  if (seek && playUrl && edit.cues[i]) seekTo(edit.cues[i].start);
                }}
                onChange={saveEdit}
                onUndo={undoEdit}
                onRedo={redoEdit}
                onTyping={(index, text) => setTyping(text === null ? null : { key: editKey, index, text })}
                focusRow={editFocus}
                listRef={listRef}
              />
            ) : (
            <div ref={listRef} className="relative flex-1 min-h-[12rem] max-h-[18rem] md:max-h-none overflow-y-auto custom-scrollbar rounded-xl border border-edge bg-slate-900">
              {cues.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">No cues to show yet.</p>
              ) : (
                <>
                <div ref={previewRows.spacerRef} aria-hidden="true" style={{ height: previewRows.padTop }} />
                {cues.slice(previewRows.start, previewRows.end).map((c, k) => {
                  const i = previewRows.start + k;
                  return (
                  <button
                    key={c.index}
                    ref={previewRows.rowRef(i)}
                    type="button"
                    data-start={c.start}
                    data-end={c.end}
                    onClick={() => {
                      setPreviewIndex(i);
                      if (playUrl) seekTo(c.start);
                    }}
                    // Double-click: edit this subtitle by hand (Shift+Enter breaks its line).
                    onDoubleClick={() => onSubtitleEditChange && !aligningDub && startEditing(i)}
                    title={onSubtitleEditChange ? 'Double-click to edit this subtitle' : undefined}
                    className={`w-full text-left grid grid-cols-[2.25rem_minmax(0,1fr)] sm:grid-cols-[2.25rem_11.5rem_minmax(0,1fr)] gap-x-2.5 gap-y-0.5 px-3 py-2 border-edge items-baseline cursor-default ${i === 0 ? '' : 'border-t'} ${
                      i === activeRow ? 'bg-indigo-500/15' : 'hover:bg-slate-800/40'
                    }`}
                  >
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">{c.index}</span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {srtStamp(c.start)} → {srtStamp(c.end)}
                    </span>
                    <span className="col-span-2 sm:col-span-1 text-[13px] text-slate-100 leading-snug">
                      {c.lines.map((line, i) => <span key={i} className="block">{line}</span>)}
                    </span>
                  </button>
                  );
                })}
                <div aria-hidden="true" style={{ height: previewRows.padBottom }} />
                </>
              )}
            </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 px-5 sm:px-6 py-3.5 border-t border-edge shrink-0">
          <ArchiveSaveTo role="subtitles" className="basis-full" />
          <button type="button" onClick={handleResetDefaults} className="text-[12.5px] text-slate-400 hover:text-slate-200 px-1 cursor-default">
            Reset to defaults
          </button>
          <span className="flex-1" />
          <span className="text-[11.5px] text-slate-500">Saved for every project</span>
          <div ref={scriptMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setScriptMenuOpen((v) => !v)}
              disabled={!outSrt}
              aria-haspopup="menu"
              aria-expanded={scriptMenuOpen}
              title="Save these subtitles' text as a script"
              className={footerGhost}
            >
              <FileText className="w-3.5 h-3.5" /> Script <ChevronDown className="w-3 h-3" />
            </button>
            {scriptMenuOpen && (
              <div role="menu" aria-label="Save as script" className="absolute bottom-full mb-1.5 right-0 z-20 w-60 p-1 rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
                {SCRIPT_FORMATS.map((f) => (
                  <button key={f.id} type="button" role="menuitem" onClick={() => saveScript(f.id)} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-800 cursor-default">
                    <span className="block text-[12.5px] font-medium text-slate-100">{f.label}</span>
                    <span className="block text-[11px] text-slate-400">{f.hint}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <button type="button" onClick={handleCopy} disabled={!outSrt} className={footerGhost}>
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Copied' : 'Copy'}
          </button>
          <button type="button" onClick={handleDownloadVtt} disabled={!outSrt} className={footerGhost}>
            <Download className="w-3.5 h-3.5" /> .vtt
          </button>
          <button
            type="button"
            onClick={handleDownloadSrt}
            disabled={!outSrt}
            className="h-11 px-5 flex items-center gap-2 rounded-[10px] bg-indigo-600 hover:bg-indigo-500 text-white text-[14px] font-semibold disabled:bg-slate-800 disabled:text-slate-500 cursor-default"
          >
            <Download className="w-4 h-4" /> Download {trackName} .srt
          </button>
        </div>
        </div>
      </section>
    </div>
  );
};

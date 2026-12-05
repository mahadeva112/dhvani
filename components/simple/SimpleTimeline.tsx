import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRightToLine, LocateFixed, Magnet, Music, Scissors, Settings2, VolumeX, ZoomIn, ZoomOut } from 'lucide-react';
import { useLiveTime } from '../useLiveTime';
import { trimRange } from '../../services/lineTrim';
import { canJoin } from '../../services/simpleLineParts';
import { LINE_GAIN_MAX, LINE_GAIN_MIN } from '../../services/simpleLineEdits';
import { copiesOf, partClips, partsChanged, rollTo, shiftParts, slipBy, slipRoom, touching, trimEndTo, trimStartTo, withFade } from '../../services/simplePartEdits';
import { partEnd, partLength, type SyncEditPart } from '../../services/syncEditModel';
import { MAX_SPEAKER_DB, MIN_SPEAKER_DB, type SpeakerMonitor } from '../../services/speakerLevels';
import { computePeaks, detailPeaks, drawCentreLine, drawPeaks, isStreamedAudio, wantsDetail, type Peaks, type WaveAudio } from '../../services/waveform';
import { FADE_CURSOR, ROLL_CURSOR, TRIM_END_CURSOR, TRIM_START_CURSOR } from '../trimCursors';
import { Playhead, TimelineRuler, TimelineScrollbar, useTimelineZoom, useWindowPlayheads } from '../TimelineControls';

export interface SimpleTimelineSpeaker {
  name: string;
  /** "#rrggbb". */
  color: string;
}

export interface SimpleTimelineDub {
  key: string;
  cueIds: string[];
  speaker: string;
  start: number;
  end: number;
  roomEnd: number;
  long: boolean;
  trimmed?: boolean;
  /** Its words changed since it was voiced. */
  stale?: boolean;
  /** Taken out of the dub. */
  muted?: boolean;
  /** What it says, under its wave on a tall lane. */
  text?: string;
  /**
   * The line's parts as edited (services/syncEditModel), each drawn with its
   * wave and edited as in Edit timing. Absent: one block that only picks.
   */
  parts?: SyncEditPart[];
  /** Where its take is in the bank, and how long, in samples (with `parts`). */
  bankStart?: number;
  length?: number;
}

/** The synced take bank's sound, for the dub lines' waves. */
export interface SimpleTimelineBank {
  peaks: Peaks | null;
  sampleRate: number;
}

/** Each speaker's level, mute and solo, as Edit timing's lane heads have them. */
export interface SimpleTimelineSpeakerLevels {
  levels: Record<string, number>;
  monitor: Record<string, SpeakerMonitor>;
  onLevel: (speaker: string, db: number) => void;
  onMonitor: (speaker: string, patch: Partial<SpeakerMonitor>) => void;
}

/** A "#rrggbb" colour at `alpha`; anything else as it is. */
const tint = (color: string, alpha: number) =>
  /^#[0-9a-f]{6}$/i.test(color) ? `${color}${Math.round(alpha * 255).toString(16).padStart(2, '0')}` : color;

/** 71.84 -> "1:11.84". */
const clock = (t: number, decimals = 2) => {
  const s = Math.max(0, t || 0);
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(decimals).padStart(3 + decimals, '0')}`;
};
const shiftLabel = (seconds: number) => `${seconds >= 0 ? '+' : '−'}${Math.abs(seconds).toFixed(2)} s`;
const dbLabel = (db: number) => `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`;

/** The closest zoom the slider and keys go to, seconds on view (Ctrl + scroll goes on to single samples). */
const SLIDER_MIN_SECONDS = 0.5;
/** Each + / − press (or zoom button) shows this much less, or more. */
const ZOOM_FACTOR = 1.6;

/** Pointer within this many px of a clip's edge trims it instead of moving it. */
const EDGE_PX = 7;
/** At a cut between two clips: the middle (this many px either side) rolls it, out to CUT_EDGE_PX each side trims. */
const ROLL_PX = 3;
const CUT_EDGE_PX = 12;
/** The band along a clip's top (px) where its fade knobs are caught, and where its volume is. */
const FADE_BAND_PX = 18;
const TOP_BAND_PX = 10;
/** How close to a fade knob (px) a drag sets the fade. */
const CORNER_PX = 9;
/** Volume a vertical drag on a clip's top edge changes per pixel. */
const DB_PER_PX = 0.25;
/** Pixels within which an edge snaps. */
const SNAP_PX = 8;
/** A dub lane at least this tall shows what each line says under its wave. */
const TEXT_LANE_PX = 50;
const TEXT_BAND_PX = 14;

/** Lane heights a drag on a lane head's bottom edge sets, kept in this browser. */
const LANE_HEIGHTS_KEY = 'dhvani_simple_lane_heights';
const MIN_LANE_PX = 24;
const MAX_LANE_PX = 160;
const DEFAULT_LANE_PX = { sound: 34, background: 34, original: 30, dub: 64 } as const;
const readLaneHeights = (): Record<string, number> => {
  try {
    const saved = JSON.parse(localStorage.getItem(LANE_HEIGHTS_KEY) || '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(saved).filter(([, v]) => typeof v === 'number' && v >= MIN_LANE_PX && v <= MAX_LANE_PX)) as Record<string, number>;
  } catch {
    return {};
  }
};

/** Keeps a drag following the pointer off the clip; a pointer already gone still drags. */
const capture = (el: HTMLElement, pointerId: number) => {
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // nothing to capture
  }
};

type Zone = 'move' | 'copy' | 'slip' | 'trimL' | 'trimR' | 'stretchL' | 'stretchR' | 'rollL' | 'rollR' | 'fadeIn' | 'fadeOut' | 'gain';

const ZONE_CURSOR: Record<Zone, string> = {
  move: 'default',
  copy: 'copy',
  slip: 'ew-resize',
  trimL: TRIM_START_CURSOR,
  trimR: TRIM_END_CURSOR,
  stretchL: 'col-resize',
  stretchR: 'col-resize',
  rollL: ROLL_CURSOR,
  rollR: ROLL_CURSOR,
  fadeIn: FADE_CURSOR,
  fadeOut: FADE_CURSOR,
  gain: 'ns-resize',
};

/** What a drag does where the pointer is, then the keys that change it. */
const ZONE_HINT: Record<Zone, { text: string; keys: [string, string][] }> = {
  move: { text: 'Drag to move', keys: [['Shift', 'push the lines after'], ['Alt', 'copy'], ['Alt + Shift', 'slip'], ['Ctrl + click', 'pick several'], ['hold S', 'see the cut, let go to cut'], ['Del', 'take out']] },
  copy: { text: 'Drag to copy: the line stays, a copy goes where you drop it', keys: [['Alt + Shift', 'slip instead'], ['Esc', 'put back']] },
  slip: { text: 'Drag to slip the sound inside: the clip stays where it is', keys: [['Esc', 'put back']] },
  trimL: { text: 'Drag to trim the start', keys: [['Alt', 'stretch to fit instead'], ['Esc', 'put back']] },
  trimR: { text: 'Drag to trim the end', keys: [['Alt', 'stretch to fit instead'], ['Shift', 'push the lines after'], ['Esc', 'put back']] },
  stretchL: { text: 'Drag to stretch the line to fit: faster or slower, pitch kept; Regenerate voices it again to fit', keys: [['Esc', 'put back']] },
  stretchR: { text: 'Drag to stretch the line to fit: faster or slower, pitch kept; Regenerate voices it again to fit', keys: [['Esc', 'put back']] },
  rollL: { text: 'Drag to roll the cut: both sides follow', keys: [['Shift', 'trim one side'], ['double-click', 'join']] },
  rollR: { text: 'Drag to roll the cut: both sides follow', keys: [['Shift', 'trim one side'], ['double-click', 'join']] },
  fadeIn: { text: 'Drag the knob: fade in', keys: [['Shift', 'both ends the same'], ['double-click', 'no fade']] },
  fadeOut: { text: 'Drag the knob: fade out', keys: [['Shift', 'both ends the same'], ['double-click', 'no fade']] },
  gain: { text: "Drag up or down: this line's volume", keys: [['double-click', '0 dB']] },
};
const IDLE_HINT = 'Point at a dub line: the middle moves it, an edge trims it, a top corner fades it, the top edge sets its volume · drag across empty lane to pick several';
/** With several clips picked. */
const GROUP_KEYS: [string, string][] = [['Alt + drag', 'copy them'], ['Ctrl + D', 'duplicate'], ['Ctrl + C  Ctrl + V', 'copy, paste at the playhead'], ['Del', 'take out'], ['Ctrl + click', 'add or drop one'], ['Esc', 'let go']];
const BLADE_HINT: { text: string; keys: [string, string][] } = { text: 'Blade: click a dub line to cut it where the red line is', keys: [['B', 'blade off']] };

/** Where Simple's timeline is being dragged: the action for the history ({n} is the line's number), and what to show meanwhile. */
type Drag = { zone: Zone; key: string; label: string; snapAt: number | null };

/** Where Playback is, big, re-rendering only itself. */
const Clock: React.FC<{ currentTime: number; isPlaying: boolean; getLiveTime?: () => number | null; total: number }> = ({ currentTime, isPlaying, getLiveTime, total }) => {
  const now = useLiveTime(currentTime, isPlaying, getLiveTime, 0.04);
  return (
    <span className="font-mono tabular-nums text-[13px] text-slate-100 px-2 py-0.5 rounded-md bg-slate-900 border border-edge" title="Where the playhead is">
      {clock(now)} <span className="text-slate-500">/ {clock(total, 1)}</span>
    </span>
  );
};

/** A canvas filling its parent's width, redrawn on resize. */
const useCanvasWidth = (ref: React.RefObject<HTMLCanvasElement | null>, ofParent = true) => {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ofParent ? ref.current?.parentElement : ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, [ref, ofParent]);
  return width;
};

/**
 * The original's sound as a wave at its true level (as the other timelines
 * draw it), for the stretch `from` .. `from + seconds`, filling `share` of
 * the lane's width (the window and what is drawn past its right edge). With
 * `spans`, only inside them (one speaker's lines).
 */
const OriginalWave: React.FC<{
  audio: WaveAudio;
  from: number;
  seconds: number;
  share: number;
  color?: string;
  spans?: { start: number; end: number }[];
  inset?: number;
}> = ({ audio, from, seconds, share, color = 'rgba(148,163,184,0.8)', spans, inset = 4 }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const width = useCanvasWidth(ref);
  const peaks = useMemo(() => computePeaks(audio), [audio]);
  const [detail, setDetail] = useState<Peaks | null>(null);
  const cssWidth = Math.round(width * share);
  // Zoomed in past the stored peaks of a long file read in slices: that stretch's samples are read.
  useEffect(() => {
    setDetail(null);
    if (!isStreamedAudio(audio) || !wantsDetail(peaks, from, from + seconds, cssWidth)) return;
    let live = true;
    void detailPeaks(audio, Math.max(0, from), from + seconds).then((d) => live && setDetail(d));
    return () => {
      live = false;
    };
  }, [audio, peaks, from, seconds, cssWidth]);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || cssWidth <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const height = canvas.clientHeight || 28;
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, height);
    const data = detail ?? peaks;
    if (!spans) {
      drawPeaks(ctx, data, { x: 0, y: 0, w: cssWidth, h: height, from, to: from + seconds, style: color });
      return;
    }
    const px = cssWidth / seconds;
    for (const span of spans) {
      const a = Math.max(from, span.start);
      const b = Math.min(from + seconds, span.end);
      if (b <= a) continue;
      drawPeaks(ctx, data, { x: (a - from) * px, y: 0, w: (b - a) * px, h: height, from: a, to: b, style: color });
    }
  }, [peaks, detail, from, seconds, cssWidth, color, spans]);
  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className="absolute left-0 pointer-events-none"
      style={{ top: inset, width: `${share * 100}%`, height: `calc(100% - ${inset * 2}px)` }}
    />
  );
};

/** One part of a dub clip to draw: the part, where its sound is in the bank (seconds), how long that sound is. */
type WavePart = { part: SyncEditPart; offset: number };

/**
 * A dub clip's sound as Edit timing draws it: each part's take at its true
 * level times its volume and fades, the faded ends darkened with the ramp
 * glowing in the line's colour. Only the stretch `shown` (timeline seconds)
 * is drawn, so a deep zoom never makes a huge canvas.
 */
const ClipWave: React.FC<{
  peaks: Peaks | null;
  parts: WavePart[];
  clipStart: number;
  clipEnd: number;
  shown: { from: number; to: number };
  hue: string;
  bottom: number;
}> = React.memo(({ peaks, parts, clipStart, clipEnd, shown, hue, bottom }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const width = useCanvasWidth(ref, false);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || width <= 0 || shown.to <= shown.from) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const h = canvas.clientHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, h);
    const top = 3;
    const height = h - bottom - 6;
    if (height <= 0) return;
    const px = width / (shown.to - shown.from);
    const x = (t: number) => (t - shown.from) * px;
    drawCentreLine(ctx, { x: 0, y: top, w: width, h: height, color: tint(hue, 0.35) });
    for (const { part, offset } of parts) {
      const length = partLength(part);
      const a = Math.max(shown.from, part.start);
      const b = Math.min(shown.to, part.start + length);
      if (b <= a) continue;
      const gain = 10 ** (part.gainDb / 20);
      const start = offset + part.from;
      const bankAt = (t: number) => start + (t - part.start) * part.rate;
      drawPeaks(ctx, peaks, {
        x: x(a),
        y: top,
        w: x(b) - x(a),
        h: height,
        from: bankAt(a),
        to: bankAt(b),
        style: tint(hue, 0.95),
        gain: (t) => {
          const at = (t - start) / part.rate;
          let envelope = gain;
          if (part.fadeIn > 0) envelope *= Math.min(1, at / part.fadeIn);
          if (part.fadeOut > 0) envelope *= Math.min(1, (length - at) / part.fadeOut);
          return envelope;
        },
      });
      const shade = (x0: number, x1: number) => {
        const fill = ctx.createLinearGradient(x0, 0, x1, 0);
        fill.addColorStop(0, 'rgba(5,6,10,0.72)');
        fill.addColorStop(1, 'rgba(5,6,10,0)');
        ctx.fillStyle = fill;
        ctx.fillRect(Math.min(x0, x1), 0, Math.abs(x1 - x0), h - bottom);
      };
      const ramp = (x0: number, y0: number, x1: number, y1: number) => {
        ctx.save();
        ctx.strokeStyle = hue;
        ctx.lineWidth = 1.6;
        ctx.shadowColor = hue;
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        ctx.restore();
      };
      if (part.fadeIn > 0) {
        shade(x(part.start), x(part.start + part.fadeIn));
        ramp(x(part.start), h - bottom, x(part.start + part.fadeIn), 0);
      }
      if (part.fadeOut > 0) {
        shade(x(part.start + length), x(part.start + length - part.fadeOut));
        ramp(x(part.start + length - part.fadeOut), 0, x(part.start + length), h - bottom);
      }
    }
  }, [peaks, parts, shown.from, shown.to, hue, width, bottom]);
  const span = Math.max(0.001, clipEnd - clipStart);
  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className="absolute inset-y-0 h-full pointer-events-none"
      style={{ left: `${((shown.from - clipStart) / span) * 100}%`, width: `${((shown.to - shown.from) / span) * 100}%` }}
    />
  );
});

/** One clip of a dub line on its lane: its parts in time order, where it is, and whether it is a copy. */
type Clip = { dub: SimpleTimelineDub; id: string; parts: SyncEditPart[]; start: number; end: number; copy: boolean };

/**
 * Simple Mode's timeline, laid out as ElevenLabs' Dubbing Studio and edited
 * as Edit timing (Pro), REAPER and DaVinci Resolve are (Mock B of
 * docs/simple-audio-edit-mocks.html): the original's sound as a wave, then a
 * pair of lanes per speaker, their original lines (with their waves) over
 * their dub lines, each clip with its take's wave as edited.
 *
 * No tool is picked first: where a drag starts on a dub clip says what it
 * does. The middle moves it (Shift pushes the lines after along, Alt copies
 * it, Alt + Shift slips its sound), an edge trims it (Alt stretches the line
 * to fit, for Regenerate), the cut between two touching clips rolls (Shift
 * trims one side), the round knobs on its top corners fade it, its top edge
 * dragged up or down sets the line's volume. S cuts at the pointer, a
 * double-click on a cut joins it, on a knob takes the fade away, on the top
 * edge puts the volume back to 0 dB, anywhere else zooms to the line. Snap
 * (N) catches the original's lines, other clips' edges and the playhead, and
 * stops a moved clip at its neighbours; Ripple pushes the lines after along
 * every time. Esc puts a drag back. The hint under the lanes says what a drag
 * does where the pointer is.
 *
 * Zoom with − / + (buttons or keys), the slider, or Ctrl + scroll at the
 * pointer; F shows the whole track. ← → move 5 s, , . go to the line before
 * or after. Drag a lane head's bottom edge to make the lane taller.
 */
export const SimpleTimeline: React.FC<{
  duration: number;
  cues: { id: string; speaker: string; start: number; end: number }[];
  dubs: SimpleTimelineDub[];
  speakers: SimpleTimelineSpeaker[];
  /** The original's sound, drawn as a wave in its own lane and in each speaker's original lines. */
  wave?: WaveAudio | null;
  /** The take bank, for the dub clips' waves. */
  bank?: SimpleTimelineBank | null;
  pickedCueId: string | null;
  pickedKey: string | null;
  currentTime: number;
  isPlaying: boolean;
  getLiveTime?: () => number | null;
  targetLanguage: string;
  onSeek: (time: number) => void;
  onPick: (cueId: string) => void;
  /**
   * Dub lines' parts changed by a drag on the timeline: each line's new parts
   * by key, and the step's name for the history ({n}: the number of line
   * `key`). Without it the dub clips only pick.
   */
  onEditLines?: (changes: Record<string, SyncEditPart[]>, action: string, key: string) => void;
  /** Alt + a dub line's edge: the box its words should fill now (stretched, marked for Regenerate). */
  onTrimDub?: (key: string, box: { start: number; end: number }) => void;
  /** S over a dub line: cut it at timeline second `t`. */
  onSplitAt?: (key: string, t: number) => void;
  /** ›|‹ between two clips of a line, or a double-click on the cut: join clip `clipId` to the one after it. */
  onJoinClips?: (key: string, clipId: string) => void;
  /** Right-click on a line (either lane): its menu at the pointer. */
  onLineMenu?: (cueId: string, x: number, y: number) => void;
  /** ⚙ on a speaker's dub lane: their voice. Absent: no ⚙. */
  onVoice?: (speaker: string, anchor: HTMLElement) => void;
  /** Snap on (the project's, shared with Edit timing), and turning it on or off. Absent: on, no button. */
  snap?: boolean;
  onSnapChange?: (on: boolean) => void;
  /** Each speaker's level, mute and solo on their dub lane's head. */
  speakerLevels?: SimpleTimelineSpeakerLevels;
  /** The picked line's panel, on the right. */
  inspector?: React.ReactNode;
  /**
   * The Background lane (Keep background): null when it is not kept (the lane
   * offers it), its sound and mute when it is. Absent: no lane.
   */
  background?: { audio: WaveAudio | null; muted: boolean; gainDb: number } | null;
  /** The Background lane's head: its window (keep it, or its volume and mute). */
  onBackground?: () => void;
}> = ({
  duration,
  cues,
  dubs,
  speakers,
  wave,
  bank,
  pickedCueId,
  pickedKey,
  currentTime,
  isPlaying,
  getLiveTime,
  targetLanguage,
  onSeek,
  onPick,
  onEditLines,
  onTrimDub,
  onSplitAt,
  onJoinClips,
  onLineMenu,
  onVoice,
  snap: snapProp,
  onSnapChange,
  speakerLevels,
  inspector,
  background,
  onBackground,
}) => {
  const total = Math.max(duration, cues.length ? cues[cues.length - 1].end : 0, dubs.length ? Math.max(...dubs.map((d) => d.end)) : 0, 1);
  const zoom = useTimelineZoom(total, currentTime, { glide: true });
  const { windowStart, windowSeconds, ahead, fullSpan } = zoom;
  const heads = useWindowPlayheads({
    reportedTime: currentTime,
    isPlaying,
    getLiveTime,
    windowStart,
    windowSeconds,
    follow: zoom.follow,
    onFollow: zoom.followTo,
    glideTo: zoom.glideTo,
  });
  // Pressing play follows the playhead again.
  useEffect(() => {
    if (isPlaying) zoom.setFollow(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying]);

  const snap = snapProp ?? true;
  const [ripple, setRipple] = useState(false);
  /** Blade (B): a click on a dub line cuts it there, as DaVinci Resolve's blade; off, a drag edits by where it starts. */
  const [blade, setBlade] = useState(false);
  const [laneHeights, setLaneHeights] = useState<Record<string, number>>(readLaneHeights);
  const laneHeight = (id: string, kind: keyof typeof DEFAULT_LANE_PX) => laneHeights[id] ?? DEFAULT_LANE_PX[kind];

  const pct = (t: number) => `${(((t - windowStart) / windowSeconds) * 100).toFixed(4)}%`;
  const width = (seconds: number) => `max(4px, ${((seconds / windowSeconds) * 100).toFixed(4)}%)`;
  /** Only what can come on screen before the next redraw is drawn. */
  const inView = (start: number, end: number) => end >= windowStart - windowSeconds * 0.1 && start <= windowStart + windowSeconds + ahead;

  /** A drag's parts, by line, drawn in place of the lines' own until it is let go. */
  const [draft, setDraft] = useState<Record<string, SyncEditPart[]> | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  /** What a drag does where the pointer is now (the hint line). */
  const [hint, setHint] = useState<Zone | null>(null);
  const pickedCues = useMemo(() => new Set(dubs.find((d) => d.key === pickedKey)?.cueIds ?? (pickedCueId ? [pickedCueId] : [])), [dubs, pickedKey, pickedCueId]);
  /**
   * Clips picked together, as in Edit timing: Ctrl + click adds or drops one,
   * a drag across empty lane picks what it crosses, Ctrl + A picks them all.
   * Kept as part ids, so a cut or a join keeps them picked. A plain click
   * picks the one clip.
   */
  const [group, setGroup] = useState<string[]>([]);
  const groupSet = useMemo(() => new Set(group), [group]);
  const inGroup = (clip: Clip) => clip.parts.some((p) => groupSet.has(p.id));
  // Another line picked from outside the timeline (its card): the clips picked here are let go.
  useEffect(() => {
    setGroup((ids) => (ids.length && !dubs.some((d) => d.key === pickedKey && (d.parts ?? []).some((p) => ids.includes(p.id))) ? [] : ids));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickedKey]);

  const rate = bank?.sampleRate ?? 0;
  const editable = Boolean(onEditLines && rate > 0);
  const partsOfDub = (d: SimpleTimelineDub) => draft?.[d.key] ?? d.parts ?? null;
  /** Where a part's sound is in the bank and how long it is, seconds. */
  const audioOf = (d: SimpleTimelineDub, part: SyncEditPart) => ({
    offset: (part.audio?.bankStart ?? d.bankStart ?? 0) / Math.max(1, rate),
    seconds: (part.audio?.length ?? d.length ?? 0) / Math.max(1, rate),
  });
  const clipsOf = (d: SimpleTimelineDub): Clip[] => {
    const parts = partsOfDub(d);
    if (!parts || parts.length === 0) return [{ dub: d, id: d.key, parts: [], start: d.start, end: d.end, copy: false }];
    return partClips(parts).map((group) => ({
      dub: d,
      id: group[0].id,
      parts: group,
      start: Math.min(...group.map((p) => p.start)),
      end: Math.max(...group.map(partEnd)),
      copy: Boolean(group[0].copy),
    }));
  };

  /** The time under the pointer over the lanes (what is on screen, mid-glide too). */
  const timeAt = (clientX: number) => {
    const r = zoom.lanesRef.current?.getBoundingClientRect();
    if (!r || r.width <= 0) return 0;
    return zoom.viewStart() + Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * windowSeconds;
  };
  const secondsPerPx = () => windowSeconds / Math.max(1, zoom.lanesRef.current?.getBoundingClientRect().width ?? 1);
  const seekAt = (e: React.MouseEvent) => {
    zoom.setFollow(true);
    onSeek(timeAt(e.clientX));
  };

  // The time under the pointer: a thin line down the lanes and its time on the ruler, moved without re-rendering.
  const hoverRef = useRef<HTMLDivElement>(null);
  const hoverText = useRef<HTMLSpanElement>(null);
  const pointerX = useRef<number | null>(null);
  const showHover = (e: React.PointerEvent) => {
    pointerX.current = e.clientX;
    const el = hoverRef.current;
    const r = zoom.lanesRef.current?.getBoundingClientRect();
    if (!el || !r) return;
    el.style.display = '';
    el.style.left = `${e.clientX - r.left}px`;
    if (hoverText.current) hoverText.current.textContent = clock(timeAt(e.clientX));
  };
  const hideHover = () => {
    pointerX.current = null;
    if (hoverRef.current) hoverRef.current.style.display = 'none';
    hideCut();
  };

  // Where S (or a Blade click) would cut the dub line under the pointer: a line down that clip and its time, moved without re-rendering.
  const cutRef = useRef<HTMLDivElement>(null);
  const cutText = useRef<HTMLSpanElement>(null);
  /** S is held over a dub line: the cut line shows and follows the pointer until S is let go. */
  const sHeld = useRef(false);
  useEffect(() => {
    const drop = () => {
      sHeld.current = false;
      hideCut();
    };
    window.addEventListener('blur', drop);
    return () => window.removeEventListener('blur', drop);
  }, []);
  /** The time a cut at `clientX` would be at in `clip`, or null when there is no room to cut there (or it is a copy). */
  const cutTimeIn = (clip: Clip, clientX: number) => {
    if (!onSplitAt || clip.copy || clip.parts.length === 0) return null;
    const t = timeAt(clientX);
    return t > clip.start + 0.05 && t < clip.end - 0.05 ? t : null;
  };
  const showCut = (clip: Clip, el: HTMLElement, clientX: number) => {
    const line = cutRef.current;
    const lanes = zoom.lanesRef.current?.getBoundingClientRect();
    const t = blade || sHeld.current ? cutTimeIn(clip, clientX) : null;
    if (!line || !lanes || t === null) return hideCut();
    const box = el.getBoundingClientRect();
    line.style.display = '';
    line.style.left = `${clientX - lanes.left}px`;
    line.style.top = `${box.top - lanes.top}px`;
    line.style.height = `${box.height}px`;
    line.dataset.blade = blade ? 'on' : 'off';
    if (cutText.current) cutText.current.textContent = `${blade ? 'Click to cut' : 'Let go of S to cut'} · ${clock(t)}`;
  };
  function hideCut() {
    if (cutRef.current) cutRef.current.style.display = 'none';
  }

  /** The own parts of `d` in time order (copies left out). */
  const ownParts = (d: SimpleTimelineDub) => (partsOfDub(d) ?? []).filter((p) => !p.copy).sort((a, b) => a.start - b.start);
  /** The part of the same line touching `clip` on its left or right, if a cut is there. */
  const seamPartner = (clip: Clip, side: 'left' | 'right'): SyncEditPart | null => {
    if (clip.copy || clip.parts.length === 0) return null;
    const own = ownParts(clip.dub);
    if (side === 'left') {
      const first = clip.parts[0];
      return own.find((p) => p.id !== first.id && touching(p, first)) ?? null;
    }
    const last = clip.parts[clip.parts.length - 1];
    return own.find((p) => p.id !== last.id && touching(last, p)) ?? null;
  };
  const ownClipCount = (d: SimpleTimelineDub) => clipsOf(d).filter((c) => !c.copy).length;

  /** What a drag starting at (x, y) in a clip's box does: its place says, as in Edit timing. */
  const zoneAt = (clip: Clip, box: DOMRect, clientX: number, clientY: number, alt: boolean, shift: boolean): Zone => {
    const x = clientX - box.left;
    const y = clientY - box.top;
    const w = box.width;
    const length = Math.max(0.001, clip.end - clip.start);
    const px = w / length;
    const first = clip.parts[0];
    const last = clip.parts[clip.parts.length - 1];
    const edge = Math.min(EDGE_PX, w / 4);
    if (y <= FADE_BAND_PX && w >= 24) {
      if (Math.abs(x - first.fadeIn * px) <= CORNER_PX && x < w / 2) return 'fadeIn';
      if (Math.abs(x - (w - last.fadeOut * px)) <= CORNER_PX && x >= w / 2) return 'fadeOut';
    }
    if (y <= TOP_BAND_PX && w >= 24 && x > edge && x < w - edge) return 'gain';
    const cutEdge = Math.min(CUT_EDGE_PX, w / 4);
    if (!alt && seamPartner(clip, 'left') && x <= cutEdge) return !shift && x <= ROLL_PX ? 'rollL' : 'trimL';
    if (!alt && seamPartner(clip, 'right') && x >= w - cutEdge) return !shift && x >= w - ROLL_PX ? 'rollR' : 'trimR';
    const stretchy = Boolean(onTrimDub) && !clip.copy && ownClipCount(clip.dub) === 1;
    if (x <= edge) return alt && stretchy ? 'stretchL' : 'trimL';
    if (x >= w - edge) return alt && stretchy ? 'stretchR' : 'trimR';
    return alt ? (shift ? 'slip' : 'copy') : 'move';
  };

  /** The clip under the pointer, for the keys that act there (S, Alt, Shift). */
  const hovered = useRef<{ clip: Clip; el: HTMLElement; x: number; y: number } | null>(null);
  const showZone = (clip: Clip, el: HTMLElement, clientX: number, clientY: number, alt: boolean, shift: boolean) => {
    if (blade && onSplitAt) {
      el.style.cursor = cutTimeIn(clip, clientX) === null ? 'not-allowed' : 'crosshair';
      setHint(null);
      showCut(clip, el, clientX);
      return;
    }
    if (!editable || clip.parts.length === 0) {
      el.style.cursor = 'default';
      setHint(null);
      showCut(clip, el, clientX);
      return;
    }
    const zone = zoneAt(clip, el.getBoundingClientRect(), clientX, clientY, alt, shift);
    el.style.cursor = ZONE_CURSOR[zone];
    setHint(zone);
    showCut(clip, el, clientX);
  };

  /** Every dub part on the timeline but those in `skip`, with its speaker, for snapping and for room. */
  const othersOf = (skip: Set<string>) => {
    const out: { part: SyncEditPart; speaker: string; key: string }[] = [];
    for (const d of dubs) for (const part of partsOfDub(d) ?? []) if (!skip.has(part.id)) out.push({ part, speaker: d.speaker, key: d.key });
    return out;
  };
  // ---- Several clips picked ----

  /** A clip whose parts can be edited here. */
  const editableClip = (clip: Clip) => editable && clip.parts.length > 0 && Boolean(clip.dub.parts);
  const allClips = () => dubs.flatMap((d) => clipsOf(d)).filter(editableClip);
  /** The clips picked together (a plain click: the one). */
  const groupClips = () => (group.length ? allClips().filter(inGroup) : []);
  /** Two or more clips picked: a drag on one moves them all, and the keys act on them all. */
  const groupCount = groupClips().length;
  const several = groupCount > 1;
  /** What Ctrl + C, Ctrl + D and Delete act on: the clips picked, else the picked line's. */
  const pickedClips = () => {
    const picked = groupClips();
    if (picked.length) return picked;
    const d = dubs.find((x) => x.key === pickedKey);
    return d ? clipsOf(d).filter(editableClip) : [];
  };
  /** The lines' parts as they are now, by line. */
  const committedParts = (): Record<string, SyncEditPart[]> => Object.fromEntries(dubs.filter((x) => x.parts).map((x) => [x.key, x.parts!]));
  const clipsLabel = (n: number) => (n === 1 ? '1 clip' : `${n} clips`);
  /** Sends changed lines as one step of the history. */
  const commitLines = (changes: Record<string, SyncEditPart[]>, action: string, key: string) => {
    const base = committedParts();
    const changed = Object.fromEntries(Object.entries(changes).filter(([k, parts]) => !base[k] || partsChanged(base[k], parts)));
    if (Object.keys(changed).length > 0) onEditLines?.(changed, action, key);
  };
  /** Copies of `clips`, `delta` seconds on, each in its own line; the copies are picked. */
  const placeCopies = (clips: Clip[], delta: number, action: string) => {
    if (!clips.length) return;
    const base = committedParts();
    const changes: Record<string, SyncEditPart[]> = {};
    const made: string[] = [];
    for (const clip of clips) {
      const key = clip.dub.key;
      const copies = copiesOf(key, clip.parts, delta);
      made.push(...copies.map((p) => p.id));
      changes[key] = [...(changes[key] ?? base[key]), ...copies];
    }
    commitLines(changes, action, clips[0].dub.key);
    setGroup(made);
  };
  /** Ctrl + C: the picked clips, kept here for Ctrl + V. */
  const clipboard = useRef<{ key: string; parts: SyncEditPart[] }[] | null>(null);
  const copyPicked = () => {
    const clips = pickedClips();
    if (!clips.length) return false;
    clipboard.current = clips.map((c) => ({ key: c.dub.key, parts: c.parts }));
    return true;
  };
  /** Ctrl + V: copies of what Ctrl + C kept, their first one at the playhead, each on its own line's lane. */
  const pasteAtPlayhead = () => {
    const kept = (clipboard.current ?? []).filter((c) => dubs.some((d) => d.key === c.key && d.parts));
    if (!kept.length) return;
    const from = Math.min(...kept.flatMap((c) => c.parts.map((p) => p.start)));
    const now = getLiveTime?.() ?? currentTime;
    const clips = kept.map((c) => ({ dub: dubs.find((d) => d.key === c.key)!, id: c.parts[0].id, parts: c.parts, start: 0, end: 0, copy: true }));
    placeCopies(clips, now - from, `Paste ${clipsLabel(kept.length)}`);
  };
  /** Ctrl + D: copies of the picked clips right after them. */
  const duplicatePicked = () => {
    const clips = pickedClips();
    if (!clips.length) return;
    const start = Math.min(...clips.map((c) => c.start));
    const end = Math.max(...clips.map((c) => c.end));
    placeCopies(clips, end - start, `Duplicate ${clipsLabel(clips.length)}`);
  };
  /** Delete on several clips (or on a copy): copies go, lines of their own are taken out (Undo or Put back brings them back). */
  const removePicked = () => {
    const clips = groupClips();
    if (!clips.length) return false;
    const base = committedParts();
    const changes: Record<string, SyncEditPart[]> = {};
    for (const clip of clips) {
      const key = clip.dub.key;
      const ids = new Set(clip.parts.map((p) => p.id));
      const parts = changes[key] ?? base[key];
      changes[key] = clip.copy ? parts.filter((p) => !ids.has(p.id)) : parts.map((p) => (p.copy ? p : { ...p, muted: true }));
    }
    const copies = clips.filter((c) => c.copy).length;
    const lines = new Set(clips.filter((c) => !c.copy).map((c) => c.dub.key)).size;
    const said = [lines ? `take out ${lines === 1 ? '1 line' : `${lines} lines`}` : '', copies ? `remove ${copies === 1 ? '1 copy' : `${copies} copies`}` : ''].filter(Boolean).join(', ');
    commitLines(changes, said.charAt(0).toUpperCase() + said.slice(1), clips[0].dub.key);
    setGroup([]);
    return true;
  };

  /** A drag across empty lane: the box it draws (px in the lanes), and what was picked before (with Ctrl). */
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  /** Set when a box was drawn, so the click that ends it does not seek. */
  const boxDrawn = useRef(false);
  const startBox = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || !editable || blade) return;
    const lanes = zoom.lanesRef.current;
    if (!lanes) return;
    const target = e.currentTarget;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const keep = e.ctrlKey || e.metaKey ? group : [];
    const clips = allClips();
    let drawn = false;
    boxDrawn.current = false;
    capture(target, e.pointerId);
    const onMove = (ev: PointerEvent) => {
      if (!drawn && Math.abs(ev.clientX - x0) < 4 && Math.abs(ev.clientY - y0) < 4) return;
      drawn = true;
      const r = lanes.getBoundingClientRect();
      const [xa, xb] = [Math.min(x0, ev.clientX), Math.max(x0, ev.clientX)];
      const [ya, yb] = [Math.min(y0, ev.clientY), Math.max(y0, ev.clientY)];
      setBox({ left: xa - r.left, top: ya - r.top, width: xb - xa, height: yb - ya });
      const from = timeAt(xa);
      const to = timeAt(xb);
      // The speakers whose dub lanes the box crosses.
      const crossed = new Set<string>();
      lanes.querySelectorAll<HTMLElement>('[data-dub-lane]').forEach((el) => {
        const b = el.getBoundingClientRect();
        if (b.bottom > ya && b.top < yb) crossed.add(el.dataset.dubLane!);
      });
      const touched = clips.filter((c) => crossed.has(c.dub.speaker) && c.start < to && c.end > from).flatMap((c) => c.parts.map((p) => p.id));
      setGroup([...new Set([...keep, ...touched])]);
    };
    const onUp = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
      setBox(null);
      boxDrawn.current = drawn;
      // A click on empty lane lets go of the clips picked (and seeks, as before).
      if (!drawn && !keep.length) setGroup([]);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };
  /** A click on a lane: seeks, unless it ended a box. */
  const laneClick = (e: React.MouseEvent) => {
    if (boxDrawn.current) {
      boxDrawn.current = false;
      return;
    }
    seekAt(e);
  };

  /** With Snap on: the target nearest `t` within SNAP_PX (the original's lines, other clips' edges, the playhead), else null. */
  const snapTarget = (t: number, others: { part: SyncEditPart }[]) => {
    if (!snap) return null;
    const tol = SNAP_PX * secondsPerPx();
    let best: number | null = null;
    const consider = (c: number) => {
      if (Math.abs(c - t) <= tol && (best === null || Math.abs(c - t) < Math.abs(best - t))) best = c;
    };
    consider(currentTime);
    for (const c of cues) {
      consider(c.start);
      consider(c.end);
    }
    for (const { part } of others) {
      consider(part.start);
      consider(partEnd(part));
    }
    return best;
  };

  /** Ends a drag the same way, put back or let go. */
  const dragEnd = useRef<(() => void) | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dragEnd.current) {
        e.preventDefault();
        dragEnd.current();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  /** Several picked clips dragged by one of them: all move by the same time (or, with Alt, copies of them all go there). */
  const startGroupDrag = (e: React.PointerEvent<HTMLElement>, clip: Clip, zone: 'move' | 'copy') => {
    const target = e.currentTarget;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const spp = secondsPerPx();
    const base = committedParts();
    const members = groupClips();
    const memberIds = new Set(members.flatMap((c) => c.parts.map((p) => p.id)));
    const byKey = new Map<string, Clip[]>();
    for (const m of members) byKey.set(m.dub.key, [...(byKey.get(m.dub.key) ?? []), m]);
    // Copies are made once, where the clips are, and then moved like them.
    const copies = new Map<string, SyncEditPart[]>();
    if (zone === 'copy') for (const [key, clips] of byKey) copies.set(key, copiesOf(key, clips.flatMap((c) => c.parts), 0));
    const others = othersOf(zone === 'copy' ? new Set() : memberIds);
    const groupStart = Math.min(...members.map((m) => m.start));
    const groupEnd = Math.max(...members.map((m) => m.end));
    // Each clip's room on its lane (clips not picked): the group stops where the first of them would run into a neighbour.
    let lo = -groupStart;
    let hi = Infinity;
    for (const m of members) {
      const lane = others.filter((o) => o.speaker === m.dub.speaker);
      const prevEnd = Math.max(0, ...lane.filter((o) => o.part.start < m.start - 1e-6).map((o) => partEnd(o.part)));
      const nextStart = Math.min(Infinity, ...lane.filter((o) => o.part.start >= m.start - 1e-6 && partEnd(o.part) > m.end - 1e-6).map((o) => o.part.start));
      lo = Math.max(lo, Math.min(0, prevEnd - m.start));
      hi = Math.min(hi, Math.max(0, nextStart - m.end));
    }
    const after = others.filter((o) => o.part.start >= groupEnd - 1e-6);
    capture(target, e.pointerId);
    let moved = false;
    let result: { changes: Record<string, SyncEditPart[]>; action: string } | null = null;
    const n = members.length;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - x0;
      if (!moved && Math.abs(dx) < 3 && Math.abs(ev.clientY - y0) < 3) return;
      if (!moved) zoom.setFollow(false);
      moved = true;
      const pushing = zone === 'move' && (ripple || ev.shiftKey);
      let delta = dx * spp;
      let snapAt: number | null = null;
      const s = snapTarget(clip.start + delta, others);
      const en = s === null ? snapTarget(clip.end + delta, others) : null;
      if (s !== null) {
        delta = s - clip.start;
        snapAt = s;
      } else if (en !== null) {
        delta = en - clip.end;
        snapAt = en;
      }
      delta = Math.min(snap && !pushing ? hi : Infinity, Math.max(snap ? lo : -groupStart, Math.max(-groupStart, delta)));
      const changes: Record<string, SyncEditPart[]> = {};
      for (const [key, clips] of byKey) {
        if (zone === 'copy') changes[key] = [...base[key], ...copies.get(key)!.map((p) => ({ ...p, start: p.start + delta }))];
        else changes[key] = shiftParts(base[key], new Set(clips.flatMap((c) => c.parts.map((p) => p.id))), delta);
      }
      if (pushing) {
        const push = new Map<string, Set<string>>();
        for (const o of after) push.set(o.key, (push.get(o.key) ?? new Set()).add(o.part.id));
        for (const [key, set] of push) changes[key] = shiftParts(changes[key] ?? base[key], set, delta);
      }
      result = {
        changes,
        action: zone === 'copy' ? `Copy ${clipsLabel(n)}` : pushing ? `Move ${clipsLabel(n)} and the lines after` : `Move ${clipsLabel(n)}`,
      };
      setDraft(changes);
      setDrag({
        zone,
        key: clip.dub.key,
        label: `${zone === 'copy' ? 'Copy' : 'Move'} ${clipsLabel(n)} ${shiftLabel(delta)}${pushing ? ' · lines after follow' : ''}`,
        snapAt,
      });
    };
    const finish = (keep: boolean) => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onCancel);
      dragEnd.current = null;
      setDraft(null);
      setDrag(null);
      if (!moved) {
        // A click on one of them picks that one.
        if (keep) {
          setGroup(clip.parts.map((p) => p.id));
          zoom.setFollow(true);
          onSeek(clip.start);
          onPick(clip.dub.cueIds[0]);
        }
        return;
      }
      if (!keep || !result) return;
      commitLines(result.changes, result.action, clip.dub.key);
      if (zone === 'copy') setGroup([...copies.values()].flat().map((p) => p.id));
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    dragEnd.current = () => finish(false);
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onCancel);
  };

  const startClipDrag = (e: React.PointerEvent<HTMLElement>, clip: Clip) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const d = clip.dub;
    if (blade && onSplitAt) {
      const t = cutTimeIn(clip, e.clientX);
      hideCut();
      if (t !== null) onSplitAt(d.key, t);
      return;
    }
    hideCut();
    const pick = () => {
      zoom.setFollow(true);
      onSeek(clip.start);
      onPick(d.cueIds[0]);
    };
    if (!editable || clip.parts.length === 0 || !d.parts) {
      pick();
      return;
    }
    const partIds = clip.parts.map((p) => p.id);
    if (e.ctrlKey || e.metaKey) {
      // Ctrl + click adds the clip to those picked, or drops it; nothing else moves (the picked line's clips start the group).
      const start = group.length ? group : pickedClips().flatMap((c) => c.parts.map((p) => p.id));
      setGroup(inGroup(clip) ? start.filter((id) => !partIds.includes(id)) : [...new Set([...start, ...partIds])]);
      return;
    }
    const target = e.currentTarget;
    const zone = zoneAt(clip, target.getBoundingClientRect(), e.clientX, e.clientY, e.altKey, e.shiftKey);
    // One of several picked clips, held in its middle: they all move (Alt: they are all copied).
    if (several && inGroup(clip) && (zone === 'move' || zone === 'copy')) {
      startGroupDrag(e, clip, zone);
      return;
    }
    // A plain click picks this one clip.
    setGroup(partIds);
    const x0 = e.clientX;
    const y0 = e.clientY;
    const spp = secondsPerPx();
    const base: Record<string, SyncEditPart[]> = Object.fromEntries(dubs.filter((x) => x.parts).map((x) => [x.key, x.parts!]));
    const own = base[d.key];
    const ids = new Set(clip.parts.map((p) => p.id));
    const first = clip.parts[0];
    const last = clip.parts[clip.parts.length - 1];
    // Copies are made once, where the clip is, and then moved like it.
    const copies = zone === 'copy' ? copiesOf(d.key, clip.parts, 0) : [];
    const others = othersOf(zone === 'copy' ? new Set() : ids);
    const sameLane = others.filter((o) => o.speaker === d.speaker);
    // A clip's room on its lane: up to the clip before it and the one after (lines already over it are left as they are).
    const prevEnd = Math.max(0, ...sameLane.filter((o) => o.part.start < clip.start - 1e-6).map((o) => partEnd(o.part)));
    const nextStart = Math.min(Infinity, ...sameLane.filter((o) => o.part.start >= clip.start - 1e-6 && partEnd(o.part) > clip.end - 1e-6).map((o) => o.part.start));
    const room = { lo: Math.min(0, prevEnd - clip.start), hi: Math.max(0, nextStart - clip.end) };
    /** Parts of any dub line after the clip, which a ripple pushes along. */
    const after = others.filter((o) => o.part.start >= clip.end - 1e-6);
    const partner = zone === 'rollL' ? seamPartner(clip, 'left') : zone === 'rollR' ? seamPartner(clip, 'right') : null;
    const seconds = audioOf(d, first).seconds;
    const slipLimits = slipRoom(clip.parts.map((part) => ({ part, seconds: audioOf(d, part).seconds })));
    capture(target, e.pointerId);
    let moved = false;
    let result: { changes: Record<string, SyncEditPart[]>; action: string; label: string; snapAt: number | null; box?: { start: number; end: number } } | null = null;

    const withLine = (parts: SyncEditPart[], extra?: Record<string, SyncEditPart[]>) => ({ ...(extra ?? {}), [d.key]: parts });
    const rippled = (delta: number, changes: Record<string, SyncEditPart[]>) => {
      const out = { ...changes };
      const byKey = new Map<string, Set<string>>();
      for (const o of after) byKey.set(o.key, (byKey.get(o.key) ?? new Set()).add(o.part.id));
      for (const [key, set] of byKey) out[key] = shiftParts(out[key] ?? base[key], set, delta);
      return out;
    };

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - x0;
      if (!moved && Math.abs(dx) < 3 && Math.abs(ev.clientY - y0) < 3) return;
      if (!moved) zoom.setFollow(false);
      moved = true;
      const dt = dx * spp;
      const pushing = ripple || ev.shiftKey;
      let snapAt: number | null = null;
      if (zone === 'move' || zone === 'copy') {
        let delta = dt;
        const s = snapTarget(clip.start + dt, others) ?? null;
        const en = s === null ? snapTarget(clip.end + dt, others) : null;
        if (s !== null) {
          delta = s - clip.start;
          snapAt = s;
        } else if (en !== null) {
          delta = en - clip.end;
          snapAt = en;
        }
        // Snap on: it stops at its neighbours on the lane (Ripple: only at the one before). Never before 0:00.
        const lo = snap ? room.lo : -clip.start;
        const hi = snap && !(zone === 'move' && pushing) ? room.hi : Infinity;
        delta = Math.min(hi, Math.max(lo, Math.max(-clip.start, delta)));
        if (zone === 'copy') {
          const placed = copies.map((p) => ({ ...p, start: p.start + delta }));
          result = { changes: withLine([...own, ...placed]), action: 'Copy line {n}', label: `Copy ${shiftLabel(delta)}`, snapAt };
        } else {
          const line = shiftParts(own, ids, delta);
          result = {
            changes: pushing ? rippled(delta, withLine(line)) : withLine(line),
            action: pushing ? 'Move line {n} and the lines after' : 'Move line {n}',
            label: `Move ${shiftLabel(delta)}${pushing ? ' · lines after follow' : ''}`,
            snapAt,
          };
        }
      } else if (zone === 'slip') {
        const delta = Math.min(slipLimits.max, Math.max(slipLimits.min, dt));
        const line = own.map((p) => (ids.has(p.id) ? slipBy(p, delta, audioOf(d, p).seconds) : p));
        result = {
          changes: withLine(line),
          action: 'Slip line {n}',
          label: slipLimits.max - slipLimits.min < 0.001 ? 'Nothing to slip: the whole take plays · trim an edge first, then slip' : `Slip ${shiftLabel(delta)}`,
          snapAt: null,
        };
      } else if (zone === 'trimL') {
        let t = first.start + dt;
        const s = snapTarget(t, others);
        if (s !== null) t = snapAt = s;
        if (snap) t = Math.max(t, prevEnd);
        const part = trimStartTo(first, t);
        result = { changes: withLine(own.map((p) => (p.id === first.id ? part : p))), action: 'Trim line {n}', label: `Trim start ${shiftLabel(part.start - first.start)}`, snapAt };
      } else if (zone === 'trimR') {
        let t = partEnd(last) + dt;
        const s = snapTarget(t, others);
        if (s !== null) t = snapAt = s;
        if (snap && !pushing) t = Math.min(t, nextStart);
        const part = trimEndTo(last, t, audioOf(d, last).seconds);
        const line = own.map((p) => (p.id === last.id ? part : p));
        const delta = partEnd(part) - partEnd(last);
        result = {
          changes: pushing ? rippled(delta, withLine(line)) : withLine(line),
          action: pushing ? 'Trim line {n} and move the lines after' : 'Trim line {n}',
          label: `Trim end ${shiftLabel(delta)}`,
          snapAt,
        };
      } else if ((zone === 'rollL' || zone === 'rollR') && partner) {
        const [left, right] = zone === 'rollL' ? [partner, first] : [last, partner];
        let t = partEnd(left) + dt;
        const s = snapTarget(t, others.filter((o) => o.part.id !== partner.id));
        if (s !== null) t = snapAt = s;
        const rolled = rollTo(left, right, t, audioOf(d, left).seconds);
        if (!rolled) return;
        const line = own.map((p) => (p.id === left.id ? rolled.left : p.id === right.id ? rolled.right : p));
        result = { changes: withLine(line), action: 'Roll a cut in line {n}', label: `Roll ${shiftLabel(rolled.right.start - right.start)}`, snapAt };
      } else if (zone === 'stretchL' || zone === 'stretchR') {
        // The whole line's words fill a new box (as Regenerate will read it); drawn scaled meanwhile.
        const { min: shortest, max: longest } = trimRange(d.end - d.start);
        const box =
          zone === 'stretchL'
            ? { start: Math.min(d.end - shortest, Math.max(Math.max(snap ? prevEnd : 0, d.end - longest), d.start + dt)), end: d.end }
            : { start: d.start, end: Math.max(d.start + shortest, Math.min(Math.min(snap ? nextStart : Infinity, d.start + longest), d.end + dt)) };
        const k = (box.end - box.start) / Math.max(0.01, d.end - d.start);
        const line = own.map((p) => ({ ...p, start: box.start + (p.start - d.start) * k, rate: p.rate / k }));
        result = { changes: withLine(line), action: 'Stretch line {n}', label: `Stretch to ${(box.end - box.start).toFixed(2)} s · ${(1 / k).toFixed(2)}× speed`, snapAt: null, box };
      } else if (zone === 'fadeIn' || zone === 'fadeOut') {
        const value = zone === 'fadeIn' ? first.fadeIn + dt : last.fadeOut - dt;
        let line = own.map((p) => (p.id === (zone === 'fadeIn' ? first.id : last.id) ? withFade(p, zone === 'fadeIn' ? 'in' : 'out', value) : p));
        const set = zone === 'fadeIn' ? line.find((p) => p.id === first.id)!.fadeIn : line.find((p) => p.id === last.id)!.fadeOut;
        if (ev.shiftKey) {
          line = line.map((p) => (p.id === first.id ? withFade(p, 'in', set) : p));
          line = line.map((p) => (p.id === last.id ? withFade(p, 'out', set) : p));
        }
        result = {
          changes: withLine(line),
          action: ev.shiftKey ? 'Fade line {n} in and out' : zone === 'fadeIn' ? 'Fade in line {n}' : 'Fade out line {n}',
          label: `${ev.shiftKey ? 'Fade in and out' : zone === 'fadeIn' ? 'Fade in' : 'Fade out'} ${set.toFixed(2)} s`,
          snapAt: null,
        };
      } else if (zone === 'gain') {
        const db = Math.round(Math.min(LINE_GAIN_MAX, Math.max(LINE_GAIN_MIN, first.gainDb - (ev.clientY - y0) * DB_PER_PX)) * 2) / 2;
        // The line's volume: every part of its own (a copy: only the copy), as the panel's slider sets it.
        const line = own.map((p) => (clip.copy ? (ids.has(p.id) ? { ...p, gainDb: db } : p) : p.copy ? p : { ...p, gainDb: db }));
        result = { changes: withLine(line), action: 'Line {n} volume', label: `Volume ${dbLabel(db)}`, snapAt: null };
      }
      if (result) {
        setDraft(result.changes);
        setDrag({ zone, key: d.key, label: result.label, snapAt: result.snapAt });
      }
    };
    const finish = (keep: boolean) => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onCancel);
      dragEnd.current = null;
      setDraft(null);
      setDrag(null);
      if (!moved) {
        if (keep) pick();
        return;
      }
      if (!keep || !result) return;
      if (result.box) {
        onTrimDub?.(d.key, result.box);
        return;
      }
      const changed = Object.fromEntries(Object.entries(result.changes).filter(([key, parts]) => !base[key] || partsChanged(base[key], parts)));
      if (Object.keys(changed).length === 0) return;
      onEditLines?.(changed, result.action, d.key);
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    dragEnd.current = () => finish(false);
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onCancel);
  };

  /** Double-click on a clip: no fade on a knob, 0 dB on the top edge, join at a cut, else zoom to the line. */
  const clipDoubleClick = (e: React.MouseEvent<HTMLElement>, clip: Clip) => {
    e.stopPropagation();
    if (blade) return;
    const d = clip.dub;
    if (editable && d.parts && clip.parts.length) {
      const zone = zoneAt(clip, e.currentTarget.getBoundingClientRect(), e.clientX, e.clientY, false, false);
      const first = clip.parts[0];
      const last = clip.parts[clip.parts.length - 1];
      if (zone === 'fadeIn' || zone === 'fadeOut') {
        const id = zone === 'fadeIn' ? first.id : last.id;
        onEditLines!({ [d.key]: d.parts.map((p) => (p.id === id ? withFade(p, zone === 'fadeIn' ? 'in' : 'out', 0) : p)) }, zone === 'fadeIn' ? 'No fade in on line {n}' : 'No fade out on line {n}', d.key);
        return;
      }
      if (zone === 'gain') {
        const ids = new Set(clip.parts.map((p) => p.id));
        onEditLines!({ [d.key]: d.parts.map((p) => (clip.copy ? (ids.has(p.id) ? { ...p, gainDb: 0 } : p) : p.copy ? p : { ...p, gainDb: 0 })) }, 'Line {n} volume', d.key);
        return;
      }
      if ((zone === 'rollL' || zone === 'rollR' || zone === 'trimL' || zone === 'trimR') && onJoinClips) {
        const clips = clipsOf(d).filter((c) => !c.copy);
        const at = clips.findIndex((c) => c.id === clip.id);
        const left = zone === 'rollL' || zone === 'trimL' ? clips[at - 1] : clip;
        if (left && (zone === 'rollL' || zone === 'rollR' || seamPartner(clip, zone === 'trimL' ? 'left' : 'right'))) {
          onJoinClips(d.key, left.id);
          return;
        }
      }
    }
    zoomToLine(d.start, d.end);
  };

  // S held over a dub line shows where it would cut (following the pointer); let go of S and it cuts there, Esc lets it go without a cut.
  // Pressed off the dub lines, S is the page's own (it cuts the picked line at the red line). Alt and Shift show what they change.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const h = hovered.current;
      if (e.key === 'Alt' || e.key === 'Shift') {
        if (h && !drag) showZone(h.clip, h.el, h.x, h.y, e.altKey, e.shiftKey);
        // Alt alone would move the window menu's focus away from the timeline.
        if (e.key === 'Alt' && h) e.preventDefault();
        return;
      }
      const isS = e.key === 's' || e.key === 'S';
      if (isS && e.type === 'keyup') {
        if (!sHeld.current) return;
        sHeld.current = false;
        e.preventDefault();
        const t = h && pointerX.current !== null ? cutTimeIn(h.clip, pointerX.current) : null;
        hideCut();
        if (h && t !== null) onSplitAt?.(h.clip.dub.key, t);
        return;
      }
      if (e.key === 'Escape' && sHeld.current) {
        e.preventDefault();
        sHeld.current = false;
        hideCut();
        return;
      }
      if (e.type !== 'keydown' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (isS && (sHeld.current || (h && onSplitAt && !blade && !drag && !h.clip.copy && pointerX.current !== null))) {
        // Held: the key repeats; only the first press shows the line.
        e.preventDefault();
        if (!sHeld.current && h) {
          sHeld.current = true;
          showCut(h.clip, h.el, pointerX.current!);
        }
      } else if ((e.key === 'b' || e.key === 'B') && onSplitAt) {
        e.preventDefault();
        setBlade((on) => !on);
        hideCut();
      } else if ((e.key === 'n' || e.key === 'N') && onSnapChange) {
        e.preventDefault();
        onSnapChange(!snap);
      }
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
    };
  });

  // Ctrl + A picks every clip, Ctrl + C / Ctrl + V copy and paste them at the playhead, Ctrl + D duplicates them,
  // Delete takes several out (or removes a copy), Esc lets them go: as in Edit timing. Not while typing or with a window open.
  useEffect(() => {
    if (!editable) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable || (el.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'button'].includes((el as HTMLInputElement).type)))) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.shiftKey && key === 'a') {
        setGroup(allClips().flatMap((c) => c.parts.map((p) => p.id)));
      } else if (mod && !e.shiftKey && key === 'c') {
        if (!copyPicked()) return;
      } else if (mod && !e.shiftKey && key === 'v') {
        if (!clipboard.current) return;
        pasteAtPlayhead();
      } else if (mod && !e.shiftKey && key === 'd') {
        duplicatePicked();
      } else if (!mod && (e.key === 'Delete' || e.key === 'Backspace') && (several || groupClips().some((c) => c.copy))) {
        removePicked();
      } else if (!mod && e.key === 'Escape' && several && !dragEnd.current && !sHeld.current) {
        setGroup([]);
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  /** Zooms so a line fills most of the view, centred. */
  const zoomToLine = (start: number, end: number) => {
    zoom.setFollow(false);
    const span = Math.max(1, (end - start) * 1.6);
    zoom.zoomTo(span, (start + end) / 2, 0.5);
  };

  const menuAt = (cueId: string) => (e: React.MouseEvent) => {
    if (!onLineMenu) return;
    e.preventDefault();
    e.stopPropagation();
    onPick(cueId);
    onLineMenu(cueId, e.clientX, e.clientY);
  };

  // The slider runs from the whole track to SLIDER_MIN_SECONDS on view, evenly in powers of two.
  const sliderMin = Math.min(SLIDER_MIN_SECONDS, fullSpan);
  const sliderOf = (seconds: number) => (fullSpan <= sliderMin ? 0 : Math.log(fullSpan / Math.max(sliderMin, Math.min(fullSpan, seconds))) / Math.log(fullSpan / sliderMin));
  const zoomAround = (seconds: number) => {
    // About the playhead when it is on screen, else the middle of the view.
    const start = zoom.viewStart();
    const anchor = currentTime >= start && currentTime <= start + windowSeconds ? currentTime : start + windowSeconds / 2;
    zoom.zoomTo(seconds, anchor, (anchor - start) / windowSeconds);
  };

  // Keys, as in the Review player: + − zoom, F the whole track, ← → 5 s, , . the line before or after.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    const el = e.target as HTMLElement | null;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    const starts = [...new Set(cues.map((c) => c.start))].sort((a, b) => a - b);
    const lineAt = (t: number) => cues.find((c) => Math.abs(c.start - t) < 1e-6);
    if (e.key === '+' || e.key === '=') zoomAround(windowSeconds / ZOOM_FACTOR);
    else if (e.key === '-' || e.key === '_') zoomAround(windowSeconds * ZOOM_FACTOR);
    else if (e.key === 'f' || e.key === 'F') zoom.fitAll();
    else if (e.key === 'ArrowLeft') onSeek(Math.max(0, currentTime - 5));
    else if (e.key === 'ArrowRight') onSeek(Math.min(total, currentTime + 5));
    else if (e.key === ',' || e.key === '.') {
      const t = e.key === ',' ? [...starts].reverse().find((s) => s < currentTime - 0.3) : starts.find((s) => s > currentTime + 0.05);
      const cue = t === undefined ? null : lineAt(t);
      if (!cue) return;
      zoom.setFollow(true);
      onSeek(cue.start);
      onPick(cue.id);
    } else return;
    e.preventDefault();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The playhead off screen with the view held by hand: a button brings it back.
  const [offView, setOffView] = useState(false);
  const live = useLiveTime(currentTime, isPlaying, getLiveTime, 0.25);
  useEffect(() => {
    const start = zoom.viewStart();
    setOffView(zoom.zoomed && !zoom.follow && (live < start || live > start + windowSeconds));
  }, [live, zoom, windowSeconds]);

  /** A lane head's bottom edge dragged: that lane's height, kept in this browser. */
  const startLaneResize = (e: React.PointerEvent<HTMLElement>, id: string, from: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const y0 = e.clientY;
    const target = e.currentTarget;
    capture(target, e.pointerId);
    let next = from;
    const onMove = (ev: PointerEvent) => {
      next = Math.round(Math.min(MAX_LANE_PX, Math.max(MIN_LANE_PX, from + ev.clientY - y0)));
      setLaneHeights((h) => ({ ...h, [id]: next }));
    };
    const onUp = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
      setLaneHeights((h) => {
        const saved = { ...h, [id]: next };
        try {
          localStorage.setItem(LANE_HEIGHTS_KEY, JSON.stringify(saved));
        } catch {}
        return saved;
      });
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };
  const resizeGrip = (id: string, height: number) => (
    <span
      aria-hidden="true"
      title="Drag to make the lane taller or shorter · double-click: as it was"
      onPointerDown={(e) => startLaneResize(e, id, height)}
      onDoubleClick={() =>
        setLaneHeights((h) => {
          const { [id]: _gone, ...rest } = h;
          try {
            localStorage.setItem(LANE_HEIGHTS_KEY, JSON.stringify(rest));
          } catch {}
          return rest;
        })
      }
      className="absolute left-0 right-0 -bottom-[3px] h-[6px] z-10 cursor-ns-resize hover:bg-indigo-500/40"
    />
  );

  const head = 'relative flex items-center gap-2 px-3 text-[12px] text-slate-300 border-b border-edge/60';
  const lane = 'relative border-b border-edge/60 overflow-hidden';
  const iconBtn = 'w-7 h-7 rounded-md flex items-center justify-center text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 disabled:hover:bg-transparent cursor-default';
  const toggleBtn = (on: boolean) =>
    `w-7 h-7 rounded-md flex items-center justify-center cursor-default ${on ? 'bg-indigo-500/20 text-indigo-200 ring-1 ring-inset ring-indigo-400/60' : 'text-slate-400 hover:text-white hover:bg-slate-800'}`;

  const flagged = dubs.filter((d) => d.long).map((d) => ({ time: d.start, tone: 'warn' as const }));
  const colourOf = (name: string) => speakers.find((s) => s.name === name)?.color ?? '#a78bfa';
  const soloing = speakers.some((s) => speakerLevels?.monitor[s.name]?.solo);
  const silenced = (name: string) => Boolean(speakerLevels && (speakerLevels.monitor[name]?.muted || (soloing && !speakerLevels.monitor[name]?.solo)));
  const cueSpans = useMemo(() => {
    const out = new Map<string, { start: number; end: number }[]>();
    for (const c of cues) out.set(c.speaker, [...(out.get(c.speaker) ?? []), { start: c.start, end: c.end }]);
    return out;
  }, [cues]);

  const soundHeight = laneHeight('sound', 'sound');
  const backgroundHeight = laneHeight('background', 'background');
  const hintZone = drag?.zone ?? hint;

  return (
    <section aria-label="Timeline" className="bg-slate-950 border border-edge rounded-2xl overflow-hidden flex shrink-0 select-none">
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Where the playhead is, Snap and Ripple, and the zoom. */}
        <div className="h-10 flex items-center gap-2 px-3 border-b border-edge/60">
          <Clock currentTime={currentTime} isPlaying={isPlaying} getLiveTime={getLiveTime} total={total} />
          <span className="ml-auto" />
          {editable && (
            <span className="flex items-center gap-0.5 p-0.5 rounded-lg border border-edge mr-2">
              {onSnapChange && (
                <button
                  type="button"
                  onClick={() => onSnapChange(!snap)}
                  aria-pressed={snap}
                  aria-label="Snap"
                  title={`Snap (N): ${snap ? 'on' : 'off'} · lines catch the original's lines, other lines' edges and the playhead, and stop at their neighbours`}
                  className={toggleBtn(snap)}
                >
                  <Magnet className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setRipple((v) => !v)}
                aria-pressed={ripple}
                aria-label="Ripple"
                title={`Ripple: ${ripple ? 'on' : 'off'} · moving a line or trimming its end pushes the lines after it along (Shift does it once)`}
                className={toggleBtn(ripple)}
              >
                <ArrowRightToLine className="w-4 h-4" />
              </button>
              {onSplitAt && (
                <button
                  type="button"
                  onClick={() => setBlade((v) => !v)}
                  aria-pressed={blade}
                  aria-label="Blade"
                  title={`Blade (B): ${blade ? 'on' : 'off'} · a click on a dub line cuts it where the red line is (without it, S cuts at the pointer)`}
                  className={blade ? 'w-7 h-7 rounded-md flex items-center justify-center cursor-default bg-rose-500/20 text-rose-200 ring-1 ring-inset ring-rose-400/70' : toggleBtn(false)}
                >
                  <Scissors className="w-4 h-4" />
                </button>
              )}
            </span>
          )}
          <button type="button" onClick={() => zoomAround(windowSeconds * ZOOM_FACTOR)} disabled={!zoom.zoomed} className={iconBtn} aria-label="Zoom out" title="Zoom out (−)">
            <ZoomOut className="w-4 h-4" />
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={sliderOf(windowSeconds)}
            onChange={(e) => zoomAround(fullSpan * (sliderMin / fullSpan) ** Number(e.target.value))}
            className="w-24 accent-indigo-500"
            aria-label="Zoom"
            title="Zoom (Ctrl + scroll over the timeline)"
          />
          <button type="button" onClick={() => zoomAround(windowSeconds / ZOOM_FACTOR)} disabled={!zoom.canZoomIn} className={iconBtn} aria-label="Zoom in" title="Zoom in (+)">
            <ZoomIn className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[24rem] overflow-y-auto [scrollbar-width:thin]">
          <div className="flex">
            <div className="w-[10.5rem] shrink-0 border-r border-edge bg-slate-950">
              <div className="h-7 flex items-center px-3 border-b border-edge/60 text-[11px] text-slate-500">Lanes</div>
              {wave && (
                <div className={head} style={{ height: soundHeight }}>
                  Original sound
                  {resizeGrip('sound', soundHeight)}
                </div>
              )}
              {background !== undefined && onBackground && (
                <div className={head} style={{ height: backgroundHeight }}>
                  <Music className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span className="min-w-0 leading-tight flex-1">
                    <span className="block truncate">Background</span>
                    <span className="block text-[10.5px] text-slate-500 truncate">
                      {background ? (background.muted ? 'muted' : dbLabel(background.gainDb)) : 'off'}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={onBackground}
                    aria-label={background ? 'Background volume and mute' : 'Keep the background'}
                    title={background ? 'Volume, mute, M&E, remove' : "Keep the video's music and sounds under the dub (uses ElevenLabs credits; you are told first)"}
                    className={`h-6 px-2 rounded-md text-[11px] flex items-center gap-1 cursor-default ${
                      background ? 'text-slate-400 hover:text-slate-100 hover:bg-slate-800' : 'border border-edge text-slate-300 hover:text-white hover:bg-slate-800'
                    }`}
                  >
                    {background ? background.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Settings2 className="w-3.5 h-3.5" /> : 'Keep'}
                  </button>
                  {resizeGrip('background', backgroundHeight)}
                </div>
              )}
              {speakers.map((sp) => {
                const origHeight = laneHeight(`original:${sp.name}`, 'original');
                const dubHeight = laneHeight(`dub:${sp.name}`, 'dub');
                const monitor = speakerLevels?.monitor[sp.name];
                const level = speakerLevels?.levels[sp.name] ?? 0;
                return (
                  <React.Fragment key={sp.name}>
                    <div className={`${head} bg-slate-900/40`} style={{ height: origHeight }}>
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ background: sp.color }} />
                      <span className="min-w-0 leading-tight">
                        <span className="block truncate">{sp.name}</span>
                        <span className="block text-[10.5px] text-slate-500">Original</span>
                      </span>
                      {resizeGrip(`original:${sp.name}`, origHeight)}
                    </div>
                    <div className={`${head} group/head`} style={{ height: dubHeight }}>
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ background: sp.color }} />
                      <span className="min-w-0 leading-tight flex-1">
                        <span className="block truncate">{sp.name}</span>
                        <span className="block text-[10.5px] text-slate-500 truncate">
                          {targetLanguage}
                          {speakerLevels && level !== 0 ? ` · ${dbLabel(level)}` : ''}
                        </span>
                      </span>
                      {speakerLevels && (
                        <span className={`items-center gap-0.5 ${monitor?.muted || monitor?.solo ? 'flex' : 'hidden group-hover/head:flex focus-within:flex'}`}>
                          <button
                            type="button"
                            onClick={() => speakerLevels.onMonitor(sp.name, { muted: !monitor?.muted })}
                            aria-pressed={Boolean(monitor?.muted)}
                            title={`Mute ${sp.name} while listening`}
                            className={`w-[18px] h-[18px] rounded text-[10px] font-semibold flex items-center justify-center cursor-default ${monitor?.muted ? 'bg-rose-900 text-rose-100' : 'bg-slate-800 text-slate-400 hover:text-white'}`}
                          >
                            M
                          </button>
                          <button
                            type="button"
                            onClick={() => speakerLevels.onMonitor(sp.name, { solo: !monitor?.solo })}
                            aria-pressed={Boolean(monitor?.solo)}
                            title={`Hear only ${sp.name} (solo)`}
                            className={`w-[18px] h-[18px] rounded text-[10px] font-semibold flex items-center justify-center cursor-default ${monitor?.solo ? 'bg-amber-800 text-amber-100' : 'bg-slate-800 text-slate-400 hover:text-white'}`}
                          >
                            S
                          </button>
                        </span>
                      )}
                      {onVoice && (
                        <button
                          type="button"
                          onClick={(e) => onVoice(sp.name, e.currentTarget)}
                          aria-label={`Voice for ${sp.name}`}
                          title={`Voice for ${sp.name}: lines voiced from now on use it`}
                          className="w-6 h-6 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 flex items-center justify-center cursor-default"
                        >
                          <Settings2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {speakerLevels && dubHeight >= 44 && (
                        <input
                          type="range"
                          min={MIN_SPEAKER_DB}
                          max={MAX_SPEAKER_DB}
                          step={0.5}
                          value={level}
                          onChange={(e) => speakerLevels.onLevel(sp.name, Number(e.target.value))}
                          onDoubleClick={() => speakerLevels.onLevel(sp.name, 0)}
                          aria-label={`${sp.name} volume`}
                          title={`${sp.name} volume: ${dbLabel(level)} · double-click: 0 dB`}
                          className="absolute left-3 right-3 bottom-1.5 h-1 accent-indigo-500 opacity-0 group-hover/head:opacity-100 focus:opacity-100"
                        />
                      )}
                      {resizeGrip(`dub:${sp.name}`, dubHeight)}
                    </div>
                  </React.Fragment>
                );
              })}
            </div>

            <div ref={zoom.lanesRef} className="relative flex-1 min-w-0 overflow-hidden" onPointerMove={showHover} onPointerLeave={hideHover}>
              <div className="h-7 border-b border-edge/60 overflow-hidden">
                <TimelineRuler zoom={zoom} onSeek={onSeek} marks />
              </div>

              {wave && (
                <div className={`${lane} cursor-default`} style={{ height: soundHeight }} onClick={seekAt}>
                  <div ref={zoom.strip} className="absolute inset-0">
                    <OriginalWave audio={wave} from={windowStart} seconds={windowSeconds + ahead} share={(windowSeconds + ahead) / windowSeconds} />
                  </div>
                </div>
              )}

              {background !== undefined && onBackground && (
                <div className={`${lane} cursor-default ${background?.muted ? 'opacity-40' : ''}`} style={{ height: backgroundHeight }} onClick={seekAt}>
                  <div ref={zoom.strip} className="absolute inset-0">
                    {background?.audio ? (
                      <OriginalWave
                        audio={background.audio}
                        from={windowStart}
                        seconds={windowSeconds + ahead}
                        share={(windowSeconds + ahead) / windowSeconds}
                        color="rgba(52,211,153,0.7)"
                      />
                    ) : (
                      !background && <span className="absolute inset-y-0 left-3 flex items-center text-[11px] text-slate-600">Off: the dub has no music under it</span>
                    )}
                  </div>
                </div>
              )}

              {speakers.map((sp) => {
                const origHeight = laneHeight(`original:${sp.name}`, 'original');
                const dubHeight = laneHeight(`dub:${sp.name}`, 'dub');
                const band = dubHeight >= TEXT_LANE_PX ? TEXT_BAND_PX : 0;
                const quiet = silenced(sp.name);
                return (
                  <React.Fragment key={sp.name}>
                    <div className={`${lane} bg-slate-900/40`} style={{ height: origHeight }} onPointerDown={startBox} onClick={laneClick}>
                      <div ref={zoom.strip} className="absolute inset-0">
                        {cues
                          .filter((c) => c.speaker === sp.name && inView(c.start, c.end))
                          .map((c) => {
                            const on = pickedCues.has(c.id);
                            return (
                              <button
                                key={c.id}
                                type="button"
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  zoom.setFollow(true);
                                  onSeek(c.start);
                                  onPick(c.id);
                                }}
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  zoomToLine(c.start, c.end);
                                }}
                                onContextMenu={menuAt(c.id)}
                                aria-label={`${sp.name}, original line at ${clock(c.start, 1)}`}
                                title="Click to hear it · double-click to zoom to it · right-click for more"
                                className={`absolute top-1 bottom-1 rounded-md cursor-default ${on ? 'bg-slate-500/40 ring-[1.5px] ring-white' : 'bg-slate-700/40 ring-1 ring-slate-600 hover:bg-slate-600/50'}`}
                                style={{ left: pct(c.start), width: width(c.end - c.start) }}
                              />
                            );
                          })}
                        {wave && (
                          <OriginalWave
                            audio={wave}
                            from={windowStart}
                            seconds={windowSeconds + ahead}
                            share={(windowSeconds + ahead) / windowSeconds}
                            color="rgba(203,213,225,0.6)"
                            spans={cueSpans.get(sp.name)}
                            inset={6}
                          />
                        )}
                      </div>
                    </div>

                    <div className={lane} style={{ height: dubHeight }} data-dub-lane={sp.name} onPointerDown={startBox} onClick={laneClick}>
                      <div ref={zoom.strip} className="absolute inset-0">
                        {dubs
                          .filter((d) => d.speaker === sp.name)
                          .flatMap((d) => {
                            const clips = clipsOf(d);
                            const own = clips.filter((c) => !c.copy);
                            return clips
                              .filter((clip) => inView(clip.start, clip.end) || drag?.key === d.key)
                              .map((clip) => {
                                const on = d.key === pickedKey;
                                // Several picked: they are lit, not the picked line.
                                const lit = several ? inGroup(clip) : on;
                                const colour = d.long && !clip.copy ? '#f59e0b' : sp.color;
                                const lastOwn = own[own.length - 1];
                                const over = d.long && lastOwn?.id === clip.id ? Math.max(0, clip.end - d.roomEnd) : 0;
                                const fill = d.stale
                                  ? `repeating-linear-gradient(135deg, rgba(56,189,248,.35) 0 4px, ${tint(colour, 0.16)} 4px 8px)`
                                  : tint(colour, lit ? 0.3 : 0.18);
                                const edge = lit ? 'inset 0 0 0 1.5px #fff' : `inset 0 0 0 1px ${tint(d.stale ? '#38bdf8' : colour, 0.8)}`;
                                const length = Math.max(0.001, clip.end - clip.start);
                                const shown = { from: Math.max(clip.start, windowStart - windowSeconds * 0.1), to: Math.min(clip.end, windowStart + windowSeconds + ahead) };
                                const first = clip.parts[0];
                                const last = clip.parts[clip.parts.length - 1];
                                const knobs = editable && first && (on || first.fadeIn > 0 || last.fadeOut > 0);
                                const caught = drag?.key === d.key ? drag.zone : null;
                                const nextOwn = own[own.findIndex((c) => c.id === clip.id) + 1];
                                const joinable =
                                  !clip.copy && nextOwn && onJoinClips && canJoin(clip.parts[clip.parts.length - 1], nextOwn.parts[0]);
                                return (
                                  <React.Fragment key={`${d.key}:${clip.id}`}>
                                    <div
                                      role="button"
                                      tabIndex={-1}
                                      onPointerDown={(e) => startClipDrag(e, clip)}
                                      onPointerMove={(e) => {
                                        hovered.current = { clip, el: e.currentTarget, x: e.clientX, y: e.clientY };
                                        if (!drag) showZone(clip, e.currentTarget, e.clientX, e.clientY, e.altKey, e.shiftKey);
                                      }}
                                      onPointerLeave={() => {
                                        hovered.current = null;
                                        hideCut();
                                        if (!drag) setHint(null);
                                      }}
                                      onClick={(e) => e.stopPropagation()}
                                      onDoubleClick={(e) => clipDoubleClick(e, clip)}
                                      onContextMenu={menuAt(d.cueIds[0])}
                                      aria-label={`${sp.name}, ${clip.copy ? 'copy of ' : ''}dub line at ${clock(clip.start, 1)}${d.long ? ', runs long' : ''}${d.stale ? ', new words not voiced yet' : ''}${d.muted ? ', taken out' : ''}`}
                                      title={
                                        d.muted
                                          ? 'Taken out of the dub · right-click to put it back'
                                          : d.stale
                                            ? 'New words, old voice: Voice changed lines voices it again'
                                            : d.trimmed
                                              ? 'New length: Regenerate voices it again to fit'
                                              : undefined
                                      }
                                      className={`group/dub absolute top-[3px] rounded-md overflow-hidden touch-none ${caught ? 'z-10 shadow-lg' : ''} ${
                                        d.trimmed ? 'outline-dashed outline-[1.5px] outline-offset-[-2px] outline-sky-400' : ''
                                      } ${d.muted || quiet ? 'opacity-35' : ''} ${clip.copy ? 'border border-dashed border-white/40' : ''}`}
                                      style={{ left: pct(clip.start), width: width(length), bottom: 3, background: fill, boxShadow: edge }}
                                    >
                                      {bank && clip.parts.length > 0 && shown.to > shown.from && (
                                        <ClipWave
                                          peaks={bank.peaks}
                                          parts={clip.parts.map((part) => ({ part, offset: audioOf(d, part).offset }))}
                                          clipStart={clip.start}
                                          clipEnd={clip.end}
                                          shown={shown}
                                          hue={colour}
                                          bottom={band}
                                        />
                                      )}
                                      {band > 0 && d.text && own[0]?.id === clip.id && (
                                        <span className="absolute left-1.5 right-1 bottom-0 h-[14px] text-[10.5px] leading-[14px] text-slate-300/90 truncate pointer-events-none">{d.text}</span>
                                      )}
                                      {over > 0 && (
                                        <span
                                          className="absolute inset-y-0 right-0 pointer-events-none"
                                          style={{
                                            width: `${Math.min(100, (over / length) * 100)}%`,
                                            background: 'repeating-linear-gradient(135deg, rgba(245,158,11,.4) 0 3px, transparent 3px 6px)',
                                          }}
                                        />
                                      )}
                                      {knobs &&
                                        (['in', 'out'] as const).map((end) => {
                                          const at = end === 'in' ? first.fadeIn / length : 1 - last.fadeOut / length;
                                          const held = caught === (end === 'in' ? 'fadeIn' : 'fadeOut');
                                          return (
                                            <span
                                              key={end}
                                              aria-hidden="true"
                                              className="absolute top-[2px] w-[9px] h-[9px] -ml-[4.5px] rounded-full pointer-events-none"
                                              style={{
                                                left: `clamp(6px, ${(at * 100).toFixed(3)}%, calc(100% - 6px))`,
                                                background: held ? '#fff' : colour,
                                                boxShadow: held ? `0 0 0 3px ${tint(colour, 0.45)}` : '0 0 0 1.5px rgba(2,6,23,.9)',
                                              }}
                                            />
                                          );
                                        })}
                                    </div>
                                    {joinable && (
                                      <span
                                        role="button"
                                        tabIndex={-1}
                                        onPointerDown={(e) => e.stopPropagation()}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onJoinClips!(d.key, clip.id);
                                        }}
                                        title="Join these two clips (M): the right one follows on from the left again, as voiced"
                                        aria-label="Join clips"
                                        // Under the clips' bottom edge and only on the picked line, so the cut itself stays free to roll.
                                        className={`absolute bottom-0 z-20 -translate-x-1/2 h-3.5 px-1 rounded-t bg-slate-950/90 ring-1 ring-white/40 text-[9.5px] leading-[14px] font-mono text-white cursor-default ${
                                          on ? '' : 'hidden'
                                        }`}
                                        style={{ left: pct((clip.end + nextOwn!.start) / 2) }}
                                      >
                                        ›|‹
                                      </span>
                                    )}
                                  </React.Fragment>
                                );
                              });
                          })}
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}

              {/* The box a drag across empty lane draws: the clips it crosses are picked. */}
              {box && (
                <div
                  aria-hidden="true"
                  className="absolute z-30 pointer-events-none rounded-sm border border-indigo-300/80 bg-indigo-400/15"
                  style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
                />
              )}
              {/* Where an edge snapped. */}
              {drag?.snapAt != null && <div aria-hidden="true" className="absolute top-7 bottom-0 w-px bg-yellow-300/80 pointer-events-none z-10" style={{ left: pct(drag.snapAt) }} />}
              {/* Where S or the Blade would cut the line under the pointer. */}
              <div ref={cutRef} aria-hidden="true" data-blade="off" className="group/cut absolute w-0 pointer-events-none z-[25]" style={{ display: 'none' }}>
                <span className="absolute inset-y-0 -left-px border-l-2 border-dashed border-white/90 group-data-[blade=on]/cut:border-solid group-data-[blade=on]/cut:border-rose-400" />
                <span className="absolute -top-[5px] -left-[4px] w-0 h-0 border-x-[4px] border-x-transparent border-t-[5px] border-t-white group-data-[blade=on]/cut:border-t-rose-400" />
                <span
                  ref={cutText}
                  className="absolute -top-[19px] left-1.5 px-1.5 py-px rounded bg-white text-slate-950 font-mono text-[10.5px] whitespace-nowrap shadow group-data-[blade=on]/cut:bg-rose-500 group-data-[blade=on]/cut:text-white"
                />
              </div>
              {/* The time under the pointer. */}
              <div ref={hoverRef} aria-hidden="true" className="absolute top-0 bottom-0 w-px bg-slate-300/40 pointer-events-none z-10" style={{ display: 'none' }}>
                <span ref={hoverText} className="absolute top-1 left-1 px-1.5 py-px rounded bg-slate-100 text-slate-950 font-mono text-[10.5px] whitespace-nowrap" />
              </div>
              <Playhead ref={heads(0)} cap className="z-20" />
              {offView && (
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    zoom.setFollow(true);
                    zoom.followTo(live);
                  }}
                  className="absolute z-30 right-1.5 top-8 h-6 px-2 flex items-center gap-1 rounded-md border border-indigo-500/50 bg-indigo-950/90 text-[11px] text-indigo-200 cursor-default"
                  title="Back to the playhead, and keep it in view"
                >
                  <LocateFixed className="w-3 h-3" /> Playhead
                </button>
              )}
            </div>
          </div>
        </div>

        {/* What a drag does where the pointer is, or what the drag is doing now. */}
        {editable && (
          <div className="h-7 flex items-center gap-3 px-3 border-t border-edge/60 text-[11.5px] text-slate-400 whitespace-nowrap overflow-hidden" aria-live="polite">
            {drag ? (
              <span className="font-mono text-slate-100">{drag.label}</span>
            ) : several && !blade && (!hintZone || hintZone === 'move' || hintZone === 'copy') ? (
              <>
                <span className="text-indigo-200">{groupCount} clips picked · drag one to move them all</span>
                {GROUP_KEYS.map(([k, v]) => (
                  <span key={k}>
                    <kbd className="px-1 rounded bg-slate-800 border border-edge font-mono text-[10.5px] text-slate-200">{k}</kbd> {v}
                  </span>
                ))}
              </>
            ) : blade && onSplitAt ? (
              <>
                <span className="text-rose-200">{BLADE_HINT.text}</span>
                {BLADE_HINT.keys.map(([k, v]) => (
                  <span key={k}>
                    <kbd className="px-1 rounded bg-slate-800 border border-edge font-mono text-[10.5px] text-slate-200">{k}</kbd> {v}
                  </span>
                ))}
              </>
            ) : hintZone ? (
              <>
                <span className="text-slate-200">{ZONE_HINT[hintZone].text}</span>
                {ZONE_HINT[hintZone].keys.map(([k, v]) => (
                  <span key={k}>
                    <kbd className="px-1 rounded bg-slate-800 border border-edge font-mono text-[10.5px] text-slate-200">{k}</kbd> {v}
                  </span>
                ))}
              </>
            ) : (
              <span>{IDLE_HINT}</span>
            )}
          </div>
        )}

        {/* The whole track: where the view is, each line in its speaker's colour, the lines to look at in amber. */}
        <div className="px-3 py-1.5 border-t border-edge/60" style={{ paddingLeft: 'calc(10.5rem + 0.75rem)' }}>
          <TimelineScrollbar
            inset
            total={total}
            windowStart={windowStart}
            windowSeconds={windowSeconds}
            currentTime={live}
            markers={flagged}
            lines={dubs.map((d) => ({ from: d.start, to: d.end, color: colourOf(d.speaker) }))}
            onScroll={zoom.scrollTo}
          />
        </div>
      </div>
      {inspector && <aside className="w-[15rem] shrink-0 border-l border-edge p-3 flex flex-col gap-3 overflow-y-auto max-h-[28rem]">{inspector}</aside>}
    </section>
  );
};

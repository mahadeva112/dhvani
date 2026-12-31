import { captionAnimAt, captionFrameKey, chunkCaptions, styleForCue, captionMotion, needsSaying, type CaptionAnim, type CaptionCue, type CaptionLookPatch, type CaptionStyle } from './captionStyle.ts';
import { followFrames, followFrameTime } from './follow.ts';
import { graphemeCount, MOTION_STEP_MS, motionStep, movingSpans, WORD_FX_SPAN, type Played } from './motion/play.ts';
import { hasShape, LOOP_PERIOD, SWAP_SECONDS, textAt, textBuildSpans, textDecos, textFrameKey, textKinetic, textMotion, textPlay, type TextItem } from './textOverlay.ts';
import { decoSpans } from './textDeco.ts';
import { captionIndexAt, captionWordTimes, sayingWordAt, type SaidWord, type VideoTrim } from './videoEdit.ts';

/* What Video edit's MP4 is made of, worked out before anything is sent: its size, and what is drawn over the picture as a run of pictures. */

export type ExportQuality = 'high' | 'standard' | 'small';

/** Heights offered for the MP4; null keeps the video's own. Never larger than the video. */
export const EXPORT_HEIGHTS = [null, 2160, 1440, 1080, 720, 480] as const;

type Picture = { width: number; height: number };
/**
 * How many times larger than V1's own video its picture is somewhere: a clip on
 * V1 with the same shape and more lines (a stretch enlarged in Fix the picture).
 * 1 when there is none.
 */
export const largerBy = (video: Picture | null, onV1: readonly (Picture | null)[]): number =>
  video ? onV1.reduce((k, p) => (p && Math.abs((p.width / p.height) * (video.height / video.width) - 1) < 0.02 && p.height > video.height * Math.max(k, 1.05) ? p.height / video.height : k), 1) : 1;
/** The heights to pick from under "Same as the video", the largest first. */
export const heightsFor = (video: Picture | null, larger = 1): number[] => {
  if (!video) return [];
  const most = Math.round((video.height * larger) / 2) * 2;
  const list = EXPORT_HEIGHTS.filter((h): h is NonNullable<typeof h> => h !== null && h < most && h !== video.height) as number[];
  return larger > 1 ? [most, ...list] : list;
};
/** The height a setting comes to with this video: null is the video's own. */
export const heightFor = (height: number | null, video: Picture | null, larger = 1): number | null => {
  if (height === null || !video) return null;
  const most = Math.round((video.height * larger) / 2) * 2;
  return height < most ? (height === video.height ? null : height) : larger > 1 ? most : null;
};

/** The MP4's size: the video's own, or `height` lines with its shape kept; even numbers, never larger than the video, or than what was made larger of it (`larger` times). */
export const exportSize = (video: Picture, height: number | null, larger = 1) => {
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  if (!height || height >= Math.ceil(video.height * larger) + 2 || height === video.height) return { width: even(video.width), height: even(video.height) };
  return { width: even((video.width * height) / video.height), height: even(height) };
};

/** One look a caption takes: its text, the word being said (-1 for none), and where it is in coming in and going. */
export interface CaptionFrame {
  text: string;
  saying: number;
  inShare: number;
  outShare: number;
  /** Its MotionCaption animation and words' own looks, at this picture's moment; absent when it has none. */
  anim?: CaptionAnim;
  /** Its own look over the style for all; absent when it has none. */
  look?: CaptionLookPatch;
}

/** One picture of what is drawn over the video: the caption on screen (or none), each text on screen at its motion, and the moment the person is cut from (null when no text is behind them). */
export interface OverlayFrame {
  caption: CaptionFrame | null;
  texts: { id: string; inShare: number; outShare: number; loopPhase: number; ms?: number }[];
  person: number | null;
}

/** Pictures a second while something moves: a new one for each frame of a 30 fps video. */
export const MOTION_FPS = 30;

/** Pictures a second of a text that moves the whole time it shows: a motion comp's own rate (60 at most), or MOTION_FPS. */
const movingFps = (t: TextItem) => (t.comp && !t.keys && !textKinetic(t) ? Math.min(60, t.comp.fps) : Math.max(MOTION_FPS, Math.min(60, t.comp?.fps ?? 0)));

type Timed = { start: number; end: number };

/** The moments a thing coming in and going changes: a step every 1/MOTION_FPS s through each, and where each ends. */
const motionPoints = (item: Timed, seconds: number, moves: boolean, fades: boolean, into: Set<number>) => {
  const step = 1 / MOTION_FPS;
  const d = Math.max(0.01, Math.min(seconds, (item.end - item.start) / 2));
  const add = (t: number) => into.add(Math.round(t * 1e6) / 1e6);
  if (moves) {
    for (let t = item.start + step; t < item.start + d - 1e-6; t += step) add(t);
    add(item.start + d);
  }
  if (fades) for (let t = item.end - d; t < item.end - 1e-6; t += step) add(t);
};

const quantize = (v: number) => Math.round(v * 1000) / 1000;

/** A picture every MOTION_STEP_MS through each stretch (ms from `start` s) in which an animation moves. */
const spanPoints = (start: number, spans: [number, number][], into: Set<number>) => {
  for (const [a, b] of spans) {
    for (let ms = a; ms < b; ms += MOTION_STEP_MS) into.add(Math.round((start + ms / 1000) * 1e6) / 1e6);
    into.add(Math.round((start + b / 1000) * 1e6) / 1e6);
  }
};

/** Where a caption's animation and its words' effects move. */
const captionSpans = (play: Played | null, cue: CaptionCue): [number, number][] => {
  const n = Math.max(1, graphemeCount(cue.text));
  const spans: [number, number][] = play ? [...movingSpans(play, n)] : [];
  if (Object.values(cue.words ?? {}).some((w) => w.effect && w.effect !== 'none' && w.effect !== 'glow'))
    spans.push([WORD_FX_SPAN[0], WORD_FX_SPAN[1] + (play?.letters ? n * play.letters.stepMs : 0)]);
  return spans;
};

/** A loop's place on one of the MOTION_FPS steps of its turn, so each turn after the first reuses the same pictures. */
const loopStep = (item: TextItem, phase: number) => {
  if (!item.loop || item.loop === 'none') return 0;
  const steps = Math.max(1, Math.round((LOOP_PERIOD[item.loop] / (item.loopSpeed || 1)) * MOTION_FPS));
  // Pictures are taken mid-step, so the step is the one the moment falls in.
  return (Math.floor(phase * steps) % steps) / steps;
};

/**
 * Everything drawn over the kept stretch as a run of pictures: each distinct
 * look once in `frames` (the first is nothing), and `entries` saying which
 * shows for how many seconds, back to back from the trim's start to its end.
 * A picture changes where a caption or a text starts or ends, where a word
 * is said (with the highlight or words coming in one by one), and every
 * 1/MOTION_FPS s while something comes in or goes. With `cutFps`, a text
 * behind the person (T2) gets a picture for every frame of the video while it
 * shows, each cut round the person in that frame (`person`).
 */
export const overlayRun = (
  cues: CaptionCue[],
  words: SaidWord[],
  style: Pick<CaptionStyle, 'highlight' | 'animIn' | 'animOut' | 'animSeconds'> & Partial<CaptionStyle>,
  texts: TextItem[],
  trim: VideoTrim,
  cutFps = 0
): { frames: OverlayFrame[]; entries: { frame: number; duration: number }[] } => {
  // Words at a time: each caption as its pieces, the same list the preview draws.
  cues = chunkCaptions(style as CaptionStyle, cues, (c) => captionWordTimes(c, words), words);
  const sorted = cues.filter((c) => c.end > c.start && c.text.trim()).sort((a, b) => a.start - b.start);
  const shown = texts.filter((t) => t.end > t.start && (t.text.trim() || hasShape(t)));
  const sayingOn = needsSaying(style as CaptionStyle);
  const captionMoves = style.animIn === 'fade' || style.animIn === 'pop' || style.animIn === 'slide';

  // Where anything changes.
  const points = new Set<number>([trim.start, trim.end]);
  const wordsOf = new Map<number, SaidWord[]>();
  sorted.forEach((cue, n) => {
    points.add(cue.start);
    points.add(cue.end);
    if (sayingOn) {
      const times = captionWordTimes(cue, words);
      wordsOf.set(n, times);
      for (const w of times) if (w.start > cue.start && w.start < cue.end) points.add(w.start);
    }
    const anim = captionAnimAt(style as CaptionStyle, cues, cue, cue.start);
    if (anim.play || cue.words) spanPoints(cue.start, captionSpans(anim.play, cue), points);
    else motionPoints(cue, style.animSeconds, captionMoves, style.animOut === 'fade', points);
    // Shapes round it come in and leave on their own timing.
    spanPoints(cue.start, decoSpans(styleForCue(style as CaptionStyle, cue.look).shade?.deco, (cue.end - cue.start) * 1000), points);
  });
  for (const t of shown) {
    points.add(t.start);
    points.add(t.end);
    const played = textPlay(t);
    if (played) spanPoints(t.start, movingSpans(played, Math.max(1, graphemeCount(t.text))), points);
    spanPoints(t.start, textBuildSpans(t), points);
    if (textDecos(t)) spanPoints(t.start, decoSpans(textDecos(t), (t.end - t.start) * 1000), points);
    else {
      motionPoints({ start: t.start, end: t.end }, t.animSeconds, t.animIn !== 'none', false, points);
      motionPoints({ start: t.start, end: t.end }, t.outSeconds ?? t.animSeconds, false, t.animOut !== 'none', points);
    }
    // Word changes: each a change, with its flash drawn a step at a time.
    for (const sw of t.swaps ?? []) {
      const at0 = t.start + sw.at;
      if (at0 >= t.end) continue;
      points.add(Math.round(at0 * 1e6) / 1e6);
      for (let at = at0 + 1 / MOTION_FPS; at < Math.min(t.end, at0 + SWAP_SECONDS) - 1e-6; at += 1 / MOTION_FPS) points.add(Math.round(at * 1e6) / 1e6);
      points.add(Math.round(Math.min(t.end, at0 + SWAP_SECONDS) * 1e6) / 1e6);
    }
    // A loop (or keyframes, words coming one at a time, or a drawn shape following them) moves the whole time it shows.
    if (t.keys || t.lottie || t.comp || textKinetic(t) || (t.loop && t.loop !== 'none')) {
      const rate = movingFps(t);
      for (let k = 1; t.start + k / rate < t.end - 1e-6; k++) points.add(Math.round((t.start + k / rate) * 1e6) / 1e6);
    }
    // Stuck to a thing: a picture for each frame of the video, on the frames' own edges, so it never shakes against it.
    if (t.follow) {
      const until = Math.min(t.end, trim.end);
      for (let k = 0; k < followFrames(t.follow); k++) {
        const at = t.start + followFrameTime(t.follow, k);
        if (at >= until - 1e-6) break;
        if (at > Math.max(t.start, trim.start) + 1e-6) points.add(Math.round(at * 1e6) / 1e6);
      }
    }
    // Behind the person: one picture per video frame, on the frames' own edges counted from the trim's start.
    if (cutFps > 0 && t.behind) {
      const until = Math.min(t.end, trim.end);
      for (let k = Math.max(0, Math.ceil((t.start - trim.start) * cutFps - 1e-6)); ; k++) {
        const at = trim.start + k / cutFps;
        if (at >= until - 1e-6) break;
        points.add(Math.round(at * 1e6) / 1e6);
      }
    }
  }
  const cuts = [...points].filter((t) => t >= trim.start && t <= trim.end).sort((a, b) => a - b);

  const frames: OverlayFrame[] = [{ caption: null, texts: [], person: null }];
  const keys = new Map<string, number>([['', 0]]);
  const entries: { frame: number; duration: number }[] = [];
  for (let n = 0; n + 1 < cuts.length; n++) {
    const a = cuts[n];
    const b = cuts[n + 1];
    if (b - a <= 0.0005) continue;
    // A picture shows things as they are at the middle of its own stretch.
    const t = (a + b) / 2;
    const at = captionIndexAt(sorted, t);
    let caption: CaptionFrame | null = null;
    if (at >= 0) {
      const cue = sorted[at];
      const motion = captionMotion({ ...(style as CaptionStyle), highlight: false }, cue, t);
      const still = motion.inShare >= 1 && motion.outShare <= 0;
      const anim = captionAnimAt(style as CaptionStyle, cues, cue, t);
      caption = {
        text: cue.text,
        saying: sayingOn ? sayingWordAt(wordsOf.get(at) ?? [], t) : -1,
        inShare: still ? 1 : quantize(motion.inShare),
        outShare: still ? 0 : quantize(motion.outShare),
        ...(anim.play || anim.words || styleForCue(style as CaptionStyle, cue.look).shade?.deco?.length ? { anim } : {}),
        ...(cue.look ? { look: cue.look } : {}),
      };
    }
    const onScreen = shown
      .filter((item) => item.start <= t && t < item.end)
      .map((item) => {
        const m = textMotion(item, t);
        return { id: item.id, inShare: quantize(m.inShare), outShare: quantize(m.outShare), loopPhase: loopStep(item, m.loopPhase), ...(item.preset || item.build || textDecos(item) || item.swaps?.length || item.keys || item.follow || item.lottie || item.comp || textKinetic(item) ? { ms: m.ms } : {}) };
      });
    const person = cutFps > 0 && shown.some((item) => item.behind && item.start <= t && t < item.end) ? Math.round(t * 1e5) / 1e5 : null;
    const key =
      (caption ? `${at}:${caption.saying}:${caption.inShare}:${caption.outShare}:${captionFrameKey(caption.anim ?? null, caption.text, styleForCue(style as CaptionStyle, sorted[at].look))}` : '') +
      onScreen
        .map((x) => {
          const item = shown.find((i) => i.id === x.id)!;
          const swap = item.swaps?.length && x.ms !== undefined ? textAt(item, x.ms) : null;
          return `|${x.id}:${x.inShare}:${x.outShare}:${x.loopPhase}:${x.ms === undefined ? '' : textFrameKey(item, x.ms)}${swap ? `:s${swap.index}:${quantize(swap.share)}` : ''}${(item.keys || item.lottie || item.comp) && x.ms !== undefined ? `:k${motionStep(x.ms)}` : ''}`;
        })
        .join('') +
      (person === null ? '' : `|p${person}`);
    let frame = keys.get(key);
    if (frame === undefined) {
      frame = frames.length;
      frames.push({ caption, texts: onScreen, person });
      keys.set(key, frame);
    }
    const last = entries[entries.length - 1];
    if (last && last.frame === frame) last.duration += b - a;
    else entries.push({ frame, duration: b - a });
  }
  if (entries.length === 0) entries.push({ frame: 0, duration: Math.max(0, trim.end - trim.start) });
  return { frames, entries };
};

/** What is drawn over the video at one moment, as overlayRun draws it then: that picture alone, for the whole of `trim`. */
export const overlayAt = (
  cues: CaptionCue[],
  words: SaidWord[],
  style: Parameters<typeof overlayRun>[2],
  texts: TextItem[],
  trim: VideoTrim,
  at: number,
  cutFps = 0
): ReturnType<typeof overlayRun> => {
  const near = overlayRun(cues, words, style, texts, { start: at, end: at + 0.004 }, cutFps);
  return { frames: [near.frames[near.entries[0].frame]], entries: [{ frame: 0, duration: trim.end - trim.start }] };
};

/** The captions alone as a run of pictures (no texts): each frame's caption, blank where there is none. */
export const captionRun = (
  cues: CaptionCue[],
  words: SaidWord[],
  style: Pick<CaptionStyle, 'highlight' | 'animIn' | 'animOut' | 'animSeconds'> & Partial<CaptionStyle>,
  trim: VideoTrim
): { frames: CaptionFrame[]; entries: { frame: number; duration: number }[] } => {
  const run = overlayRun(cues, words, style, [], trim);
  return { frames: run.frames.map((f) => f.caption ?? { text: '', saying: -1, inShare: 1, outShare: 0 }), entries: run.entries };
};

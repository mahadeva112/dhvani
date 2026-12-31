import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Loader2, RotateCcw, TriangleAlert } from 'lucide-react';
import { Select } from './Select';
import { ColorPicker } from './ColorPicker';
import { FontSelect } from './FontSelect';
import { useLiveFrame } from './useLiveTime';
import type { ReviewClock } from './ReviewVideoPanel';
import {
  CAPTION_PRESETS,
  DEFAULT_CAPTION_STYLE,
  captionAnimAt,
  chunkCaptions,
  captionFont,
  captionFrameKey,
  captionMotion,
  drawCaption,
  styleForCue,
  layoutCaption,
  needsSaying,
  type CaptionCue,
  type CaptionPlace,
  type CaptionStyle,
} from '../services/captionStyle';
import { captionIndexAt, captionWordTimes, sayingWordAt, type SaidWord } from '../services/videoEdit';
import { pickTextPart, useTextPart } from '../services/textPartPick';
import type { TextPartKey, TextPartRect } from '../services/textDeco';
import { followFrameAt, followPoint, isFlat } from '../services/follow';
import { PLATE_LOADED, coversReady, drawTextCover, drawTextItem, textFrameKey, textHasShapes, textPartsOf, textPlacedAt, textMotion, pickedMotion, type TextItem } from '../services/textOverlay';
import { cutPerson, drawBehindTexts, drawCutOut, frameAt, framePlace, loadPersonCutout, maskStoreFor, personCutoutNow, type PersonMask } from '../services/personCutout';
import { transformAt, type ClipKeys, type ClipTransform } from '../services/videoEdit';
import { centreAt, cropOrigin, cropSize, type VideoFrame } from '../services/videoFrame';
import { dragSize, footOf, wholeSize, withDragSize } from '../services/comp/parts';
import { filled } from './rangeFill';

/** What the overlay needs to cut the speaker out of the picture for texts on T2. */
export interface PersonCut {
  /** The moment of its file the video shows at a time of the timeline; the same moment when left out. */
  moment?: (t: number) => number | null;
  /** The video element showing V1 now. */
  video: () => HTMLVideoElement | null;
  /** V1's address: its frames' kept cuts (maskStoreFor). */
  url: string;
  /** Grows as more frames are cut ahead of play: a paused picture draws again with them. */
  version: number;
  /** V1 Transform and its keyframes: the cut moves with the picture. */
  move: ClipTransform | null;
  moveKeys: ClipKeys | null;
  videoSize: { width: number; height: number } | null;
  frame: VideoFrame;
  /** Off: texts on T2 draw whole, in front (to compare). */
  on: boolean;
  /** Tint the person where the cut falls. */
  showCut: boolean;
}

/*
 * Video edit's captions as they will look over the picture: drawn on a
 * canvas laid exactly over the video's picture with the same function the
 * MP4 export draws them with, and the Look panel that sets their style.
 */

const NO_MOVE: ClipTransform = { zoom: 1, x: 0, y: 0, rotation: 0 };
/** Whether videos here tell when each frame is presented. */
const FRAME_CALLBACKS = typeof HTMLVideoElement !== 'undefined' && 'requestVideoFrameCallback' in HTMLVideoElement.prototype;

/** The picture's place in a box it is fitted into whole (object-contain), in px. */
const fitted = (boxW: number, boxH: number, aspect: number) => {
  if (!(boxW > 0 && boxH > 0 && aspect > 0)) return { x: 0, y: 0, w: boxW, h: boxH };
  const w = Math.min(boxW, boxH * aspect);
  const h = w / aspect;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
};

/**
 * Canvas pixels per CSS pixel for the captions: the screen's own, times the
 * Program's zoom (the picture is scaled up as a whole, and a canvas drawn at
 * 1× would be stretched soft while the video keeps its detail), and never
 * below 2 so words are drawn finer than the screen and come out smooth.
 * Kept under 8192 px a side and 40 million pixels.
 */
export const canvasRatio = (w: number, h: number, zoom = 1): number => {
  const screen = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
  const want = Math.max(2, screen * Math.max(1, zoom));
  if (!(w > 0 && h > 0)) return want;
  return Math.min(want, 8192 / w, 8192 / h, Math.sqrt(40e6 / (w * h)));
};

/** A length in CSS px rounded to whole screen pixels, so the canvas sits on the pixel grid. */
const onPixels = (v: number) => {
  const screen = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
  return Math.round(v * screen) / screen;
};

/**
 * The captions drawn over the picture. It draws again only when the caption
 * or the word being said changes, or the style or the size does, so playing
 * costs nothing between words.
 */
export const CaptionOverlay: React.FC<{
  captions: CaptionCue[];
  /** The dub's words in time order, for the word being said. */
  words: SaidWord[];
  style: CaptionStyle;
  clock: ReviewClock;
  /** The picture's width over its height; until known, 16:9. */
  aspect: number | null;
  /** Safe area guides: the action-safe and title-safe frames (5 % and 10 % in from each edge). */
  guides?: boolean;
  /** Where a phone app's own buttons and labels cover the picture, shaded (the preview only). */
  platform?: SafePlatform | null;
  /** Rule-of-thirds lines over the picture, to place things by. */
  thirds?: boolean;
  /** Text over the picture (the Text tab), drawn over the captions. */
  texts?: TextItem[];
  /** The text picked in the Text tab: framed, and dragged on the picture to move it. */
  selectedTextId?: string | null;
  /** A text dragged to a new centre (0–1 across and down); `done` when the drag ends. */
  onTextDrag?: (id: string, x: number, y: number, done: boolean) => void;
  /** A text clicked on the picture: it is picked (and can be dragged at once). */
  onTextPick?: (id: string) => void;
  /** A motion double-clicked: it has no words to type here, so it opens in Motion, as from the timeline. */
  onTextOpen?: (id: string) => void;
  /** The picked text changed on the picture: sized, boxed, turned or typed in; `done` when the drag ends. */
  onTextChange?: (id: string, patch: Partial<TextItem>, done: boolean) => void;
  /** The captions dragged up or down: where they now sit. */
  onCaptionMove?: (place: CaptionPlace, margin: number, done: boolean) => void;
  /** How far the Program is zoomed: a pointer's move on screen is this much larger than on the picture. */
  zoom?: number;
  /** For texts behind the person: the picture to cut them from. */
  person?: PersonCut;
}> = ({ captions: allCaptions, words, style, clock, aspect, guides = false, platform = null, thirds = false, texts = [], selectedTextId = null, onTextDrag, onTextPick,
  onTextOpen, onTextChange, onCaptionMove, zoom = 1, person }) => {
  // Words at a time: each caption as its pieces, the same list the MP4 draws.
  const captions = chunkCaptions(style, allCaptions, (c) => captionWordTimes(c, words), words);
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [fontsReady, setFontsReady] = useState(0);
  const drawn = useRef('');
  const time = useRef(clock.currentTime);
  /** Where the picked text is drawn now, in px of the picture, for its frame and its drag. */
  const [pickedBox, setPickedBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  /** Every text on the picture now, and the caption, in px of the picture: what can be grabbed. */
  const [hitBoxes, setHitBoxes] = useState<{
    texts: { id: string; x: number; y: number; w: number; h: number }[];
    caption: { x: number; y: number; w: number; h: number } | null;
    /** The picked text's parts (its box, shapes, picture) on screen, and its shapes' unit in screen px. */
    parts: { em: number; list: (Omit<TextPartRect, 'rect'> & { x: number; y: number; w: number; h: number })[] } | null;
  }>({ texts: [], caption: null, parts: null });
  const hitKey = useRef('');
  /** While dragging: the centre lines a text has snapped to. */
  const [snapped, setSnapped] = useState<{ x: boolean; y: boolean } | null>(null);
  /** The text being typed in on the picture (double-click), and what is typed so far. */
  const [typing, setTyping] = useState<{ id: string; text: string } | null>(null);
  /** The picked text's part picked on its own (a bar, its box), if any. */
  const pickedPart = useTextPart(selectedTextId);
  /** The last cut and the frame it was made from, so a frame is cut once; kept to draw while the next frame is not cut yet. */
  const lastCut = useRef<{ video: HTMLVideoElement; frame: string; mask: PersonMask | null } | null>(null);
  /** The frame the video shows now, by its own time, told by the video itself (requestVideoFrameCallback). */
  const shownFrame = useRef<{ video: HTMLVideoElement; mediaTime: number } | null>(null);
  /** How long the last cut made while playing took, ms: a slow computer skips a frame's cut and keeps the last one. */
  const liveCost = useRef(0);
  /** Counts up when the cutter has loaded, to draw again with the hole. */
  const [cutReady, setCutReady] = useState(0);
  /** The video a seek listener is on: a paused picture draws again once its new frame is there. */
  const listening = useRef<HTMLVideoElement | null>(null);
  const drawRef = useRef<(t: number, force?: boolean) => void>(() => {});
  const onSeeked = useRef(() => drawRef.current(time.current, true));
  useEffect(
    () => () => {
      listening.current?.removeEventListener('seeked', onSeeked.current);
      listening.current?.removeEventListener('loadeddata', onSeeked.current);
    },
    []
  );

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const read = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // A font that is not loaded yet draws in a fallback; draw again once it is.
  useEffect(() => {
    const sample = captions.slice(0, 20).map((c) => c.text).join(' ') || 'Aa';
    document.fonts
      ?.load(captionFont(style, 32), sample)
      .then(() => setFontsReady((n) => n + 1))
      .catch(() => {});
  }, [style.font, style.bold, captions]);

  const pic = fitted(box.w, box.h, aspect || 16 / 9);

  /**
   * The cut for the frame shown: kept ready (cut ahead of play), else the
   * last one made for it, else cut now from the video on screen. `live`:
   * the video holds exactly that frame now (paused, or just presented);
   * otherwise the last cut is drawn until the frame's own comes.
   */
  const maskOf = (video: HTMLVideoElement, frame: string, live: boolean): PersonMask | null => {
    const store = maskStoreFor(person?.url ?? '');
    const n = frame.startsWith('n') ? Number(frame.slice(1)) : NaN;
    if (store && Number.isFinite(n)) {
      const kept = store.maskFor(n);
      if (kept !== undefined) {
        lastCut.current = { video, frame, mask: kept };
        return kept;
      }
    }
    const known = lastCut.current;
    if (known && known.video === video && known.frame === frame) return known.mask;
    const fallback = known && known.video === video ? known.mask : null;
    if (!live) return fallback;
    // Playing on a slow computer: every other frame keeps the last cut.
    if (clock.isPlaying && liveCost.current > 24) {
      liveCost.current = 0;
      return fallback;
    }
    const segmenter = personCutoutNow();
    if (!segmenter) {
      void loadPersonCutout()
        .then(() => setCutReady((k) => k + 1))
        .catch(() => undefined);
      return fallback;
    }
    const began = performance.now();
    const mask = cutPerson(segmenter, video, video.videoWidth, video.videoHeight);
    liveCost.current = performance.now() - began;
    if (store && Number.isFinite(n)) store.set(n, mask);
    lastCut.current = { video, frame, mask: store && Number.isFinite(n) ? (store.maskFor(n) ?? mask) : mask };
    return lastCut.current.mask;
  };

  /** Follows the frames the video presents, drawing each as it comes, so the cut matches the very frame on screen. */
  const watchFrames = (video: HTMLVideoElement) => {
    type Frames = HTMLVideoElement & { requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number };
    const v = video as Frames;
    if (typeof v.requestVideoFrameCallback !== 'function') return;
    const tick = (_now: number, meta: { mediaTime: number }) => {
      if (listening.current !== video) return;
      shownFrame.current = { video, mediaTime: meta.mediaTime };
      liveFrame.current = true;
      drawRef.current(time.current);
      liveFrame.current = false;
      v.requestVideoFrameCallback!(tick);
    };
    v.requestVideoFrameCallback(tick);
  };
  /** True while drawing for a frame the video has just presented. */
  const liveFrame = useRef(false);

  const draw = (t: number, force = false) => {
    // Cut only when the video surely holds the frame it says: drawing on its own frame callback (paused or playing). Without those callbacks, only while paused.
    const live = liveFrame.current || (!clock.isPlaying && !FRAME_CALLBACKS);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const index = captionIndexAt(captions, t);
    const cue = index >= 0 ? captions[index] : null;
    const saying = cue && needsSaying(style) ? sayingWordAt(captionWordTimes(cue, words), t) : -1;
    const motion = cue ? captionMotion(style, cue, t) : { inShare: 1, outShare: 0 };
    const anim = cue ? captionAnimAt(style, captions, cue, t) : null;
    // While paused, the picked text shows whole, so it can be seen as it is edited; playing, it moves as in the MP4.
    const onScreen = texts
      .filter((item) => item.start <= t && t < item.end)
      .map((item): { item: TextItem; motion: ReturnType<typeof pickedMotion> } => ({ item, motion: !clock.isPlaying && item.id === selectedTextId ? pickedMotion(item, t) : textMotion(item, t) }));
    const behind = onScreen.filter(({ item }) => item.behind);
    /** Hears each frame `video` puts on screen. */
    const listenTo = (video: HTMLVideoElement | null) => {
      if (video === listening.current) return;
      listening.current?.removeEventListener('seeked', onSeeked.current);
      listening.current?.removeEventListener('loadeddata', onSeeked.current);
      video?.addEventListener('seeked', onSeeked.current);
      video?.addEventListener('loadeddata', onSeeked.current);
      listening.current = video;
      shownFrame.current = null;
      if (video) watchFrames(video);
    };
    // Stuck to a thing in V1: while it plays, where that is in the frame on screen, which may be a frame off the clock.
    if (clock.isPlaying && person && onScreen.some(({ item }) => item.follow?.view?.startsWith('v1:'))) {
      const shown = person.video();
      listenTo(shown);
      const at = shownFrame.current?.video === shown ? shownFrame.current?.mediaTime : undefined;
      const now = person.moment ? person.moment(t) : t;
      const off = at !== undefined && now !== null ? at + 0.004 - now : 0;
      if (Math.abs(off) < 0.2) for (const o of onScreen) if (o.item.follow?.view?.startsWith('v1:')) o.motion = { ...o.motion, at: (t + off - o.item.start) * 1000 };
    }
    // The frame the person is cut from: the one the video shows now.
    let cutFrom: HTMLVideoElement | null = null;
    let cutKey = '';
    let cutFrame = 'none';
    if (behind.length > 0 && person?.on) {
      cutFrom = person.video();
      listenTo(cutFrom);
      const store = maskStoreFor(person.url);
      const shownAt = shownFrame.current?.video === cutFrom ? shownFrame.current.mediaTime : cutFrom?.currentTime;
      // The frame by number once its rate is known (the kept cuts are by number), else by its time.
      cutFrame = cutFrom && cutFrom.readyState >= 2 && shownAt !== undefined ? (store ? `n${frameAt(shownAt, store.fps)}` : `t${shownAt.toFixed(4)}`) : 'none';
      cutKey = `${cutFrame}:${person.showCut}:${store?.has(Number(cutFrame.slice(1))) ? 1 : 0}`;
    }
    // Drawn again only when what shows changes: the caption, the word, a text, a step of their motion, or the frame a text is cut from.
    const key =
      `${index}:${saying}:${Math.round(motion.inShare * 40)}:${Math.round(motion.outShare * 40)}:${cue ? captionFrameKey(anim, cue.text, styleForCue(style, cue.look)) : ''}` +
      onScreen
        .map(({ item, motion: m }) => `|${item.id}:${Math.round(m.inShare * 40)}:${Math.round(m.outShare * 40)}:${Math.round(m.loopPhase * 60)}:${m.ms === undefined ? 's' : textFrameKey(item, m.ms)}${m.at !== undefined && item.follow ? `@${followFrameAt(item.follow, m.at / 1000)}` : ''}`)
        .join('') +
      `|p${cutKey}|c${coversReady(onScreen.map((o) => o.item)) ? 1 : 0}`;
    if (!force && key === drawn.current) return;
    drawn.current = key;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let mask: PersonMask | null = null;
    if (cutFrom && cutFrom.readyState >= 2 && cutFrom.videoWidth > 0 && cutFrame !== 'none') mask = maskOf(cutFrom, cutFrame, live);
    // The Frame's window at this moment, so the cut lines up with the cropped picture.
    const vs = person?.videoSize ?? null;
    const crop = vs && person && person.frame.ratio !== 'source' ? cropSize(vs, person.frame.ratio) : null;
    const win = vs && crop && person ? { ...cropOrigin(vs, crop, centreAt(person.frame, t)), width: crop.width, height: crop.height } : null;
    const place = framePlace(canvas.width, canvas.height, vs, win, person?.move || person?.moveKeys ? transformAt(person.move ?? NO_MOVE, person.moveKeys, t) : null);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // What hides the video's own words (the Screen page's replacements) is part of the picture: under everything else.
    for (const { item } of onScreen) drawTextCover(ctx, item, canvas.width, canvas.height);
    let picked: { x: number; y: number; w: number; h: number } | null = null;
    const ratio = canvas.width / Math.max(1, canvas.clientWidth || canvas.width);
    // Under the person (T2), the person's tint when asked, then the captions and T1 over everything.
    const behindBoxes = drawBehindTexts(ctx, behind, mask, place, clock.isPlaying ? 'low' : 'high');
    if (mask && person?.showCut) drawCutOut(ctx, mask, place);
    const scaled = (b: { x: number; y: number; w: number; h: number }) => ({ x: b.x / ratio, y: b.y / ratio, w: b.w / ratio, h: b.h / ratio });
    const grabbable: { id: string; x: number; y: number; w: number; h: number }[] = [];
    for (const [id, b] of behindBoxes) grabbable.push({ id, ...scaled(b) });
    const pickedBehind = selectedTextId ? behindBoxes.get(selectedTextId) : undefined;
    if (pickedBehind) picked = scaled(pickedBehind);
    let captionBox: { x: number; y: number; w: number; h: number } | null = null;
    if (cue) {
      const cueStyle = styleForCue(style, cue.look);
      const drawn = drawCaption(ctx, cue.text, cueStyle, canvas.width, canvas.height, saying, motion, anim);
      // Where the caption block sits, to grab it by: as drawn, or (while it is not showing) where it would be.
      let laid = drawn;
      if (!laid) {
        ctx.save();
        ctx.font = captionFont(cueStyle, (cueStyle.size / 100) * canvas.height);
        laid = layoutCaption(cue.text, cueStyle, canvas.width, canvas.height, (s) => ctx.measureText(s).width);
        ctx.restore();
      }
      if (laid.boxes.length > 0) {
        const x0 = Math.max(0, Math.min(...laid.boxes.map((b) => b.x)));
        const y0 = Math.min(...laid.boxes.map((b) => b.y));
        const x1 = Math.min(canvas.width, Math.max(...laid.boxes.map((b) => b.x + b.width)));
        const y1 = Math.max(...laid.boxes.map((b) => b.y + b.height));
        captionBox = scaled({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
      }
    }
    for (const { item, motion: m } of onScreen) {
      if (item.behind) continue;
      const drawnBox = drawTextItem(ctx, item, canvas.width, canvas.height, m);
      if (drawnBox) grabbable.push({ id: item.id, ...scaled(drawnBox) });
      if (item.id === selectedTextId && drawnBox) picked = scaled(drawnBox);
    }
    const drawnParts = selectedTextId ? textPartsOf(selectedTextId) : undefined;
    const nextHit = {
      texts: grabbable,
      caption: captionBox,
      parts: drawnParts?.parts.length ? { em: drawnParts.em / ratio, list: drawnParts.parts.map(({ rect, ...p }) => ({ ...p, ...scaled(rect) })) } : null,
    };
    const hk = JSON.stringify(nextHit, (_, v) => (typeof v === 'number' ? Math.round(v) : v));
    if (hk !== hitKey.current) {
      hitKey.current = hk;
      setHitBoxes(nextHit);
    }
    setPickedBox((prev) =>
      prev && picked && Math.abs(prev.x - picked.x) < 0.5 && Math.abs(prev.y - picked.y) < 0.5 && Math.abs(prev.w - picked.w) < 0.5 && Math.abs(prev.h - picked.h) < 0.5
        ? prev
        : picked
    );
  };
  drawRef.current = draw;

  // Size, zoom, style or captions changed: the canvas is set again and drawn now.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ratio = canvasRatio(pic.w, pic.h, zoom);
    canvas.width = Math.max(1, Math.round(pic.w * ratio));
    canvas.height = Math.max(1, Math.round(pic.h * ratio));
    draw(time.current, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pic.w, pic.h, zoom, style, captions, words, fontsReady, texts, selectedTextId, clock.isPlaying, cutReady, person?.on, person?.showCut, person?.frame, person?.videoSize, person?.version, person?.move, person?.moveKeys]);

  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, (t) => {
    time.current = t;
    draw(t);
  });
  // A clean plate (a replaced screen text's cover) or a motion comp's picture that has just loaded: drawn now, not at the next frame.
  useEffect(() => {
    const again = () => drawRef.current(time.current, true);
    window.addEventListener(PLATE_LOADED, again);
    return () => window.removeEventListener(PLATE_LOADED, again);
  }, []);

  return (
    <div ref={boxRef} className="pointer-events-none absolute inset-0">
      <canvas ref={canvasRef} className="absolute" style={{ left: onPixels(pic.x), top: onPixels(pic.y), width: pic.w, height: pic.h }} />
      {guides && (
        <div aria-hidden="true" className="absolute" style={{ left: pic.x, top: pic.y, width: pic.w, height: pic.h }}>
          <span className="absolute inset-[5%] rounded-sm border border-dashed border-amber-300/55" />
          <span className="absolute inset-[10%] rounded-sm border border-dashed border-white/25" />
        </div>
      )}
      {platform && (
        <div aria-hidden="true" className="absolute" style={{ left: pic.x, top: pic.y, width: pic.w, height: pic.h }}>
          {SAFE_PLATFORMS.find((p) => p.id === platform)?.zones.map(([x, y, w, h], n) => (
            <span
              key={n}
              className="absolute bg-rose-500/20 border border-dashed border-rose-300/60"
              style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` }}
            />
          ))}
          <span className="absolute left-1.5 top-1.5 px-1.5 rounded bg-black/60 text-[10px] text-rose-100">{SAFE_PLATFORMS.find((p) => p.id === platform)?.label}: keep words out of the red</span>
        </div>
      )}
      {thirds && (
        <div aria-hidden="true" className="absolute" style={{ left: pic.x, top: pic.y, width: pic.w, height: pic.h }}>
          {[1, 2].map((n) => (
            <React.Fragment key={n}>
              <span className="absolute top-0 bottom-0 border-l border-white/35" style={{ left: `${(n * 100) / 3}%` }} />
              <span className="absolute left-0 right-0 border-t border-white/35" style={{ top: `${(n * 100) / 3}%` }} />
            </React.Fragment>
          ))}
        </div>
      )}
      {snapped && (snapped.x || snapped.y) && (
        <div aria-hidden="true" className="absolute" style={{ left: pic.x, top: pic.y, width: pic.w, height: pic.h }}>
          {snapped.x && <span className="absolute top-0 bottom-0 left-1/2 border-l border-fuchsia-400" />}
          {snapped.y && <span className="absolute left-0 right-0 top-1/2 border-t border-fuchsia-400" />}
        </div>
      )}
      {onCaptionMove && hitBoxes.caption && (
        <div
          aria-hidden="true"
          title="Drag the captions up or down"
          className="pointer-events-auto absolute rounded-sm cursor-ns-resize touch-none hover:outline hover:outline-1 hover:outline-dashed hover:outline-sky-300/80 hover:outline-offset-2"
          style={{ left: pic.x + hitBoxes.caption.x, top: pic.y + hitBoxes.caption.y, width: hitBoxes.caption.w, height: hitBoxes.caption.h }}
          onPointerDown={(e) => {
            if (e.button !== 0 || pic.h <= 0 || !hitBoxes.caption) return;
            e.preventDefault();
            e.stopPropagation();
            const block = hitBoxes.caption.h / pic.h;
            const top0 = hitBoxes.caption.y / pic.h;
            const cy = e.clientY;
            const target = e.currentTarget;
            target.setPointerCapture(e.pointerId);
            const at = (ev: PointerEvent): { place: CaptionPlace; margin: number } => {
              const top = Math.min(1 - block, Math.max(0, top0 + (ev.clientY - cy) / zoom / pic.h));
              const centre = top + block / 2;
              if (!ev.altKey && Math.abs(centre - 0.5) < 0.04) return { place: 'middle', margin: style.margin };
              const r = (v: number) => Math.round(Math.min(45, Math.max(0, v * 100)) * 10) / 10;
              return centre < 0.5 ? { place: 'top', margin: r(top) } : { place: 'bottom', margin: r(1 - top - block) };
            };
            const move = (ev: PointerEvent) => {
              const p = at(ev);
              setSnapped(p.place === 'middle' ? { x: false, y: true } : null);
              onCaptionMove(p.place, p.margin, false);
            };
            const up = (ev: PointerEvent) => {
              target.removeEventListener('pointermove', move);
              target.removeEventListener('pointerup', up);
              setSnapped(null);
              const p = at(ev);
              onCaptionMove(p.place, p.margin, true);
            };
            target.addEventListener('pointermove', move);
            target.addEventListener('pointerup', up);
          }}
        />
      )}
      {onTextDrag &&
        hitBoxes.texts.map((b) => {
          const isPicked = b.id === selectedTextId;
          const box = isPicked && pickedBox ? pickedBox : b;
          const found = texts.find((t) => t.id === b.id);
          if (!found) return null;
          // A keyed text's handles sit where its keyframes have it now.
          const item = textPlacedAt(found, clock.getLiveTime?.() ?? clock.currentTime);
          /** Drags the text by its centre; it snaps to the picture's middle lines unless Alt is held. */
          const startMove = (e: React.PointerEvent<HTMLDivElement>) => {
            if (e.button !== 0 || pic.w <= 0 || pic.h <= 0) return;
            e.preventDefault();
            e.stopPropagation();
            if (!isPicked) onTextPick?.(item.id);
            pickTextPart(item.id, null);
            const start = { cx: e.clientX, cy: e.clientY, x: item.x, y: item.y };
            const target = e.currentTarget;
            target.setPointerCapture(e.pointerId);
            let moved = false;
            const at = (ev: PointerEvent) => {
              let x = Math.min(1, Math.max(0, start.x + (ev.clientX - start.cx) / zoom / pic.w));
              let y = Math.min(1, Math.max(0, start.y + (ev.clientY - start.cy) / zoom / pic.h));
              const sx = !ev.altKey && Math.abs(x - 0.5) < 0.012;
              const sy = !ev.altKey && Math.abs(y - 0.5) < 0.012;
              if (sx) x = 0.5;
              if (sy) y = 0.5;
              return { x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000, sx, sy };
            };
            const move = (ev: PointerEvent) => {
              if (!moved && Math.hypot(ev.clientX - start.cx, ev.clientY - start.cy) < 3) return;
              moved = true;
              const p = at(ev);
              setSnapped({ x: p.sx, y: p.sy });
              onTextDrag(item.id, p.x, p.y, false);
            };
            const up = (ev: PointerEvent) => {
              target.removeEventListener('pointermove', move);
              target.removeEventListener('pointerup', up);
              setSnapped(null);
              if (!moved) return;
              const p = at(ev);
              onTextDrag(item.id, p.x, p.y, true);
            };
            target.addEventListener('pointermove', move);
            target.addEventListener('pointerup', up);
          };
          // How far the thing it is stuck to has turned it, over its own turn.
          const stuckTurn = item.follow && !isFlat(item.follow) ? followPoint(item.follow, (clock.getLiveTime?.() ?? clock.currentTime) - item.start, 0, 0).turn : 0;
          const turn = (item.rotation ?? 0) + stuckTurn;
          const titled = Boolean(item.title) && item.title !== 'none';
          /** A handle dragged: corners size the text (and its box), sides set its box's width or height, the knob turns it. */
          const startHandle = (kind: HandleKind) => (e: React.PointerEvent<HTMLSpanElement>) => {
            const rect = canvasRef.current?.getBoundingClientRect();
            if (e.button !== 0 || !onTextChange || !rect || rect.width <= 0 || pic.w <= 0 || pic.h <= 0) return;
            e.preventDefault();
            e.stopPropagation();
            const rad = (turn * Math.PI) / 180;
            const cos = Math.cos(rad);
            const sin = Math.sin(rad);
            /** The pointer on the picture, in its px. */
            const onPic = (ev: { clientX: number; clientY: number }) => ({ x: ((ev.clientX - rect.left) / rect.width) * pic.w, y: ((ev.clientY - rect.top) / rect.height) * pic.h });
            const c0 = { x: item.x * pic.w, y: item.y * pic.h };
            /** The pointer in the text's own turned frame, from its centre. */
            const local = (ev: { clientX: number; clientY: number }) => {
              const q = onPic(ev);
              const dx = q.x - c0.x;
              const dy = q.y - c0.y;
              return { u: dx * cos + dy * sin, v: -dx * sin + dy * cos, dx, dy };
            };
            const w0 = box.w;
            const h0 = box.h;
            const size0 = item.size;
            const frame0 = item.frame;
            const shapes0 = textHasShapes(item);
            const shapeSize0 = item.shapeSize ?? item.size;
            const first = local(e);
            const d0 = Math.max(4, Math.hypot(first.u, first.v));
            const r4 = (v: number) => Math.round(v * 10000) / 10000;
            // A motion title is sized about where it stands, looked for once.
            const comp0 = item.comp;
            const grown0 = comp0 && dragSize(comp0);
            const foot0 = comp0 && wholeSize(comp0) !== undefined ? footOf(comp0) : undefined;
            const patchAt = (ev: PointerEvent): Partial<TextItem> => {
              const { u, v, dx, dy } = local(ev);
              if (comp0) {
                const k = Math.hypot(u, v) / d0;
                if (grown0 !== undefined) return { comp: withDragSize(comp0, grown0 * k, foot0) };
                // In 3D, or seen by a camera: its zoom, on every keyframe it has.
                const zoom = item.keys?.scale?.length ? item.keys.scale : [{ t: 0, v: 1 }];
                return { keys: { ...item.keys, scale: zoom.map((z) => ({ ...z, v: Math.min(4, Math.max(0.1, z.v * k)) })) } };
              }
              if (kind === 'rot') {
                let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
                if (deg > 180) deg -= 360;
                if (ev.shiftKey) deg = Math.round(deg / 15) * 15;
                else if (!ev.altKey) for (const snap of [-180, -90, 0, 90, 180]) if (Math.abs(deg - snap) < 2.5) deg = snap;
                deg = Math.round((deg - stuckTurn) * 10) / 10;
                return { rotation: deg === 0 ? undefined : deg === -180 ? 180 : deg };
              }
              if (kind === 'nw' || kind === 'ne' || kind === 'sw' || kind === 'se') {
                const size = Math.round(Math.min(30, Math.max(2, (size0 * Math.hypot(u, v)) / d0)) * 10) / 10;
                const k = size / size0;
                // A corner sizes the letters only: its box, shapes, picture (a title's own box, bars and icons too) keep their size.
                if (!ev.shiftKey) return { size, ...(shapes0 ? { shapeSize: shapeSize0 } : {}) };
                // Shift: the whole of it, letters, shapes and box together.
                return {
                  size,
                  ...(item.shapeSize ? { shapeSize: Math.round(Math.min(60, Math.max(1, item.shapeSize * k)) * 10) / 10 } : {}),
                  ...(frame0 ? { frame: { ...frame0, w: r4(frame0.w * k), ...(frame0.h ? { h: r4(frame0.h * k) } : {}) } } : {}),
                };
              }
              // A side: the box's width or height, the far side staying put (Alt: both sides move).
              const across = kind === 'e' || kind === 'w';
              const sign = kind === 'e' || kind === 's' ? 1 : -1;
              const reach = across ? u : v;
              const len0 = across ? w0 : h0;
              const len = Math.max(12, ev.altKey ? Math.abs(reach) * 2 : sign * reach + len0 / 2);
              const shift = ev.altKey ? 0 : (sign * (len - len0)) / 2;
              const mx = across ? shift * cos : -shift * sin;
              const my = across ? shift * sin : shift * cos;
              const x = r4(Math.min(1, Math.max(0, (c0.x + mx) / pic.w)));
              const y = r4(Math.min(1, Math.max(0, (c0.y + my) / pic.h)));
              const frame = across ? { ...(frame0 ?? {}), w: r4(len / pic.w) } : { ...(frame0 ?? { w: r4(w0 / pic.w) }), h: r4(len / pic.h) };
              return { x, y, frame };
            };
            const target = e.currentTarget;
            target.setPointerCapture(e.pointerId);
            // A motion title only clicked at its corner stays as it was.
            let pulled = !comp0;
            const move = (ev: PointerEvent) => {
              pulled ||= Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) >= 3;
              if (pulled) onTextChange(item.id, patchAt(ev), false);
            };
            const up = (ev: PointerEvent) => {
              target.removeEventListener('pointermove', move);
              target.removeEventListener('pointerup', up);
              if (pulled) onTextChange(item.id, patchAt(ev), true);
            };
            target.addEventListener('pointermove', move);
            target.addEventListener('pointerup', up);
          };
          /** Nothing of it is typed on the picture: an icon, a Lottie, a motion (its words are its layers'). */
          const wordless = Boolean(item.icon || item.comp || item.lottie);
          const isTyping = typing?.id === item.id;
          // Its parts (box, shapes, picture), each picked on its own; under the text, so a click on the letters still picks the text.
          const parts = isPicked && !titled && !isTyping && onTextChange ? hitBoxes.parts : null;
          /** A part clicked: picked on its own (its rows open in the Inspector); a shape is also dragged to a new place. */
          const startPart = (key: TextPartKey, movable: boolean) => (e: React.PointerEvent<HTMLSpanElement>) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            pickTextPart(item.id, key);
            const index = key.startsWith('deco:') ? Number(key.slice(5)) : -1;
            const deco = item.shade?.deco?.[index];
            if (!movable || !deco || !parts || !onTextChange) return;
            const start = { cx: e.clientX, cy: e.clientY, dx: deco.dx ?? 0, dy: deco.dy ?? 0 };
            const rad = (turn * Math.PI) / 180;
            const em = Math.max(0.5, parts.em);
            const target = e.currentTarget;
            target.setPointerCapture(e.pointerId);
            let moved = false;
            const patchAt = (ev: PointerEvent): Partial<TextItem> => {
              const mx = (ev.clientX - start.cx) / zoom;
              const my = (ev.clientY - start.cy) / zoom;
              // In the text's own turned frame, in its shapes' unit.
              const ux = (mx * Math.cos(rad) + my * Math.sin(rad)) / em;
              const uy = (-mx * Math.sin(rad) + my * Math.cos(rad)) / em;
              const r2 = (v: number) => Math.round(Math.min(10, Math.max(-10, v)) * 100) / 100;
              const dx = r2(start.dx + ux);
              const dy = r2(start.dy + uy);
              const decos = (item.shade?.deco ?? []).map((x, i) => (i === index ? { ...x, dx: dx || undefined, dy: dy || undefined } : x));
              return { shade: { ...item.shade, deco: decos } };
            };
            const move = (ev: PointerEvent) => {
              if (!moved && Math.hypot(ev.clientX - start.cx, ev.clientY - start.cy) < 3) return;
              moved = true;
              onTextChange(item.id, patchAt(ev), false);
            };
            const up = (ev: PointerEvent) => {
              target.removeEventListener('pointermove', move);
              target.removeEventListener('pointerup', up);
              if (moved) onTextChange(item.id, patchAt(ev), true);
            };
            target.addEventListener('pointermove', move);
            target.addEventListener('pointerup', up);
          };
          /**
           * Its parts, drawn inside the text's own (turned) box, over its letters and under its handles. A part beside
           * the text is grabbed anywhere on it (at least 12 px, so a thin bar can be caught); one round the text (its
           * box, a panel) only by its edge outside the letters, so a click on the letters still picks the text.
           */
          const partsLayer =
            parts &&
            parts.list.map((p) => {
              const on = pickedPart?.part === p.key;
              const x = p.x - box.x;
              const y = p.y - box.y;
              const common = {
                role: 'button' as const,
                'aria-label': `${p.label}: pick it on its own${p.movable ? ', drag to move it' : ''}`,
                'aria-pressed': on,
                title: `${p.label}: click to change it alone${p.movable ? ' · drag to move it' : ''}`,
                onPointerDown: startPart(p.key, p.movable),
                onDoubleClick: (e: React.MouseEvent) => e.stopPropagation(),
              };
              const grab = `absolute touch-none ${p.movable ? 'cursor-move' : 'cursor-default'}`;
              /** Where it is drawn: its outline when picked or pointed at. */
              const outline = (
                <span
                  aria-hidden="true"
                  className={`absolute pointer-events-none ${on ? 'outline outline-1 outline-indigo-400' : 'hidden group-hover/part:block outline outline-1 outline-dashed outline-indigo-300/80'}`}
                  style={{ left: x, top: y, width: Math.max(1, p.w), height: Math.max(1, p.h) }}
                >
                  {on && <span className="absolute -top-[17px] left-0 h-[15px] px-1 rounded-[2px] bg-indigo-500 text-white text-[10px] leading-[15px] whitespace-nowrap">{p.label}</span>}
                </span>
              );
              if (!p.round) {
                const w = Math.max(12, p.w);
                const h = Math.max(12, p.h);
                return (
                  <span key={p.key} className="group/part contents">
                    {outline}
                    <span {...common} className={grab} style={{ left: x - (w - p.w) / 2, top: y - (h - p.h) / 2, width: w, height: h }} />
                  </span>
                );
              }
              // Round the text: four strips outside the letters' box, each at least 7 px.
              const l = Math.min(x, -7);
              const t = Math.min(y, -7);
              const r = Math.max(x + p.w, box.w + 7);
              const btm = Math.max(y + p.h, box.h + 7);
              const strips = [
                { left: l, top: t, width: r - l, height: -t },
                { left: l, top: box.h, width: r - l, height: btm - box.h },
                { left: l, top: 0, width: -l, height: box.h },
                { left: box.w, top: 0, width: r - box.w, height: box.h },
              ];
              return (
                <span key={p.key} className="group/part contents">
                  {outline}
                  {strips.map((st, k) => (
                    <span key={k} {...common} className={grab} style={st} />
                  ))}
                </span>
              );
            });
          const finishTyping = (keep: boolean) => {
            if (keep && typing && onTextChange && typing.text !== item.text) onTextChange(item.id, { text: typing.text }, true);
            setTyping(null);
          };
          return (
            <div
              key={b.id}
              role="button"
              tabIndex={isPicked ? 0 : -1}
              aria-label={isPicked ? `The picked ${wordless ? 'graphic' : 'text'}: drag to move it, arrow keys nudge it${item.comp ? ', double-click to open it in Motion' : wordless ? '' : ', double-click to type'}` : `Pick and move the ${wordless ? 'graphic' : 'text'}: ${item.text}`}
              title={
                isPicked
                  ? wordless
                    ? `Drag to move · corners: size · ${item.comp ? 'double-click or Enter: open in Motion' : 'knob: turn (Shift: 15°)'} · arrow keys nudge (Shift: more) · Alt: no snapping`
                    : `Drag to move · corners: text size (Shift: all of it) · ${titled ? '' : 'sides: box width and height · '}knob: turn (Shift: 15°) · double-click or Enter: type · arrow keys nudge (Shift: more) · Alt: no snapping`
                  : wordless
                    ? `Click to pick it, drag to move it${item.comp ? ', double-click to open it in Motion' : ''}`
                    : 'Click to pick this text, drag to move it, double-click to type'
              }
              className={`pointer-events-auto absolute rounded-sm cursor-move touch-none focus:outline-none ${
                isPicked ? `outline outline-2 outline-violet-400 outline-offset-4 ${item.behind ? 'outline-dashed' : ''}` : 'hover:outline hover:outline-1 hover:outline-dashed hover:outline-violet-300/80 hover:outline-offset-4'
              }`}
              style={{ left: pic.x + box.x, top: pic.y + box.y, width: box.w, height: box.h, zIndex: isPicked ? 3 : 2, ...(turn ? { transform: `rotate(${turn}deg)` } : {}) }}
              onPointerDown={isTyping ? undefined : startMove}
              onDoubleClick={(e) => {
                if (!onTextChange) return;
                if (wordless) {
                  // Not the timeline's or the picture's own double-click either.
                  e.stopPropagation();
                  if (item.comp) onTextOpen?.(item.id);
                  return;
                }
                e.stopPropagation();
                if (!isPicked) onTextPick?.(item.id);
                setTyping({ id: item.id, text: item.text });
              }}
              onKeyDown={(e) => {
                if (isTyping) return;
                if (e.key === 'Enter' && item.comp && onTextOpen) {
                  e.preventDefault();
                  e.stopPropagation();
                  onTextOpen(item.id);
                  return;
                }
                if (e.key === 'Enter' && onTextChange && !wordless) {
                  e.preventDefault();
                  e.stopPropagation();
                  setTyping({ id: item.id, text: item.text });
                  return;
                }
                const step = e.shiftKey ? 0.02 : 0.004;
                const d = e.key === 'ArrowLeft' ? [-step, 0] : e.key === 'ArrowRight' ? [step, 0] : e.key === 'ArrowUp' ? [0, -step] : e.key === 'ArrowDown' ? [0, step] : null;
                if (!d) return;
                e.preventDefault();
                e.stopPropagation();
                onTextDrag(item.id, Math.min(1, Math.max(0, item.x + d[0])), Math.min(1, Math.max(0, item.y + d[1])), true);
              }}
            >
              {isPicked && item.frame && <span aria-hidden="true" className="absolute inset-0 border border-dashed border-violet-300/50 pointer-events-none" />}
              {partsLayer}
              {isPicked && !isTyping && onTextChange && (
                <>
                  {(titled || item.icon || item.comp ? CORNERS : HANDLES).map((h) => (
                    <span
                      key={h.kind}
                      aria-hidden="true"
                      title={h.tip}
                      className={`absolute w-2.5 h-2.5 rounded-[2px] bg-white border border-violet-500 touch-none ${h.cls}`}
                      // A motion title is as big as the picture: its corners stand inside it, or the player's edge would hide them.
                      style={{ cursor: cursorFor(h.angle + turn), ...(item.comp ? { margin: 11 } : {}) }}
                      onPointerDown={startHandle(h.kind)}
                    />
                  ))}
                  {/* A motion title turns in Motion, by its layers. */}
                  {!item.comp && (
                    <>
                      <span aria-hidden="true" className="absolute left-1/2 -top-[26px] h-[17px] border-l border-violet-300/70 pointer-events-none" />
                      <span
                        aria-hidden="true"
                        title="Drag to turn the text (Shift: 15° steps, Alt: no snapping)"
                        className="absolute left-1/2 -top-[34px] -ml-[5px] w-2.5 h-2.5 rounded-full bg-violet-400 border border-white touch-none cursor-grab"
                        onPointerDown={startHandle('rot')}
                      />
                    </>
                  )}
                </>
              )}
              {isPicked && !onTextChange && (
                <>
                  <span className="absolute -left-1.5 -top-1.5 w-2.5 h-2.5 rounded-sm bg-white pointer-events-none" />
                  <span className="absolute -right-1.5 -bottom-1.5 w-2.5 h-2.5 rounded-sm bg-white pointer-events-none" />
                </>
              )}
              {isTyping && typing && (
                <textarea
                  autoFocus
                  aria-label="Type the text"
                  value={typing.text}
                  onChange={(e) => setTyping({ id: item.id, text: e.target.value })}
                  onFocus={(e) => e.currentTarget.select()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onBlur={() => finishTyping(true)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      finishTyping(false);
                    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      finishTyping(true);
                    }
                  }}
                  title="Enter: a new line · Ctrl + Enter or click away: done · Esc: leave it as it was"
                  className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 min-w-[160px] min-h-[48px] resize rounded-md border border-violet-400 bg-black/80 px-2 py-1 text-[14px] leading-snug text-white shadow-xl focus:outline-none cursor-text"
                  style={{ width: Math.max(160, box.w + 16), height: Math.max(48, box.h + 12) }}
                />
              )}
            </div>
          );
        })}
    </div>
  );
};

type HandleKind = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rot';
/** The picked text's handles: where each sits on its box, and which way it pulls (degrees, 0 = across). */
const HANDLES: { kind: HandleKind; cls: string; angle: number; tip: string }[] = [
  { kind: 'nw', cls: '-left-[9px] -top-[9px]', angle: 45, tip: 'Drag to make the text bigger or smaller' },
  { kind: 'n', cls: 'left-1/2 -ml-[5px] -top-[9px]', angle: 90, tip: 'Drag to set the box height (Alt: from the middle)' },
  { kind: 'ne', cls: '-right-[9px] -top-[9px]', angle: 135, tip: 'Drag to make the text bigger or smaller' },
  { kind: 'e', cls: '-right-[9px] top-1/2 -mt-[5px]', angle: 0, tip: 'Drag to set the box width: the lines wrap (Alt: from the middle)' },
  { kind: 'se', cls: '-right-[9px] -bottom-[9px]', angle: 45, tip: 'Drag to make the text bigger or smaller' },
  { kind: 's', cls: 'left-1/2 -ml-[5px] -bottom-[9px]', angle: 90, tip: 'Drag to set the box height (Alt: from the middle)' },
  { kind: 'sw', cls: '-left-[9px] -bottom-[9px]', angle: 135, tip: 'Drag to make the text bigger or smaller' },
  { kind: 'w', cls: '-left-[9px] top-1/2 -mt-[5px]', angle: 0, tip: 'Drag to set the box width: the lines wrap (Alt: from the middle)' },
];
const CORNERS = HANDLES.filter((h) => h.kind.length === 2);
/** The resize cursor nearest a pull at `deg`, so a turned text's handles still point the right way. */
const cursorFor = (deg: number) => {
  const a = (((Math.round(deg / 45) * 45) % 180) + 180) % 180;
  return a === 0 ? 'ew-resize' : a === 45 ? 'nwse-resize' : a === 90 ? 'ns-resize' : 'nesw-resize';
};

/** Where the dub's word times stand, for the highlight. */
/** A phone app whose buttons sit over a tall video. */
export type SafePlatform = 'reels' | 'shorts' | 'tiktok';
/** Where each app's own buttons, name and caption cover a 9:16 picture: [left, top, width, height] as shares of it. */
export const SAFE_PLATFORMS: { id: SafePlatform; label: string; zones: [number, number, number, number][] }[] = [
  { id: 'reels', label: 'Reels', zones: [[0, 0, 1, 0.14], [0, 0.8, 1, 0.2], [0.86, 0.45, 0.14, 0.35]] },
  { id: 'shorts', label: 'Shorts', zones: [[0, 0, 1, 0.12], [0, 0.8, 1, 0.2], [0.84, 0.4, 0.16, 0.4]] },
  { id: 'tiktok', label: 'TikTok', zones: [[0, 0, 1, 0.1], [0, 0.8, 1, 0.2], [0.85, 0.35, 0.15, 0.45]] },
];

export type WordTimingState = { status: 'idle' | 'timing' | 'done' | 'failed'; retry: () => void };

const label = 'text-[11.5px] text-slate-400';
const row = 'flex items-center justify-between gap-3';

const Toggle: React.FC<{ on: boolean; onChange: (on: boolean) => void; label: string; hint?: string }> = ({ on, onChange, label: text, hint }) => (
  <label className={`${row} cursor-default`} title={hint}>
    <span className="text-[12.5px] text-slate-200">{text}</span>
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={text}
      onClick={() => onChange(!on)}
      className={`shrink-0 w-9 h-5 rounded-full relative transition-colors cursor-default ${on ? 'bg-indigo-500' : 'bg-slate-700'}`}
    >
      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
    </button>
  </label>
);

const Range: React.FC<{ value: number; min: number; max: number; step: number; onChange: (v: number) => void; label: string; shown: string }> = ({
  value,
  min,
  max,
  step,
  onChange,
  label: text,
  shown,
}) => (
  <label className="flex flex-col gap-1">
    <span className={row}>
      <span className={label}>{text}</span>
      <span className="font-mono text-[11px] text-slate-300 tabular-nums">{shown}</span>
    </span>
    <input type="range" style={filled(value, min, max)} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-indigo-500" aria-label={text} />
  </label>
);

/** The Look panel: a ready look to start from, then each part of it. */
export const CaptionLookPanel: React.FC<{
  style: CaptionStyle;
  onChange: (style: CaptionStyle) => void;
  wordTiming: WordTimingState;
}> = ({ style, onChange, wordTiming }) => {
  const set = (patch: Partial<CaptionStyle>) => onChange({ ...style, ...patch });
  const sectionTitle = 'text-[10.5px] uppercase tracking-wide text-slate-500 font-semibold';
  return (
    <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-1 flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <span className={sectionTitle}>Start from</span>
        <div className="flex flex-wrap gap-1.5">
          {CAPTION_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => set(preset.style)}
              className="h-7 px-2.5 rounded-full border border-edge text-[11.5px] text-slate-300 hover:text-white hover:border-slate-500 cursor-default"
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onChange(DEFAULT_CAPTION_STYLE)}
            title="Back to the plain look captions start with"
            className="h-7 px-2 rounded-full text-[11.5px] text-slate-500 hover:text-slate-200 flex items-center gap-1 cursor-default"
          >
            <RotateCcw className="w-3 h-3" /> Reset
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-2.5">
        <span className={sectionTitle}>Text</span>
        <div className={row}>
          <span className={label}>Font</span>
          <FontSelect value={style.font} onChange={(font) => set({ font })} ariaLabel="Caption font" className="w-44" />
        </div>
        <Range label="Size" value={style.size} min={2.5} max={12} step={0.1} onChange={(size) => set({ size })} shown={`${style.size.toFixed(1)} %`} />
        <Toggle label="Bold" on={style.bold} onChange={(bold) => set({ bold })} />
        <div className={row}>
          <span className={label}>Colour</span>
          <ColorPicker value={style.color} onChange={(color) => set({ color })} label="Text colour" />
        </div>
        <Range label="Outline" value={style.outline} min={0} max={12} step={0.5} onChange={(outline) => set({ outline })} shown={style.outline > 0 ? `${style.outline}` : 'none'} />
        {style.outline > 0 && (
          <div className={row}>
            <span className={label}>Outline colour</span>
            <ColorPicker value={style.outlineColor} onChange={(outlineColor) => set({ outlineColor })} label="Outline colour" />
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2.5">
        <span className={sectionTitle}>Box behind</span>
        <Toggle label="Box" on={style.box} onChange={(box) => set({ box })} />
        {style.box && (
          <>
            <div className={row}>
              <span className={label}>Box colour</span>
              <ColorPicker value={style.boxColor} onChange={(boxColor) => set({ boxColor })} label="Box colour" />
            </div>
            <Range label="See-through" value={1 - style.boxOpacity} min={0} max={1} step={0.05} onChange={(v) => set({ boxOpacity: Math.round((1 - v) * 100) / 100 })} shown={`${Math.round((1 - style.boxOpacity) * 100)} %`} />
          </>
        )}
      </div>

      <div className="flex flex-col gap-2.5">
        <span className={sectionTitle}>Place</span>
        <div role="group" aria-label="Caption place" className="flex bg-slate-950 border border-edge rounded-lg p-0.5 gap-0.5">
          {(['top', 'middle', 'bottom'] as CaptionPlace[]).map((place) => (
            <button
              key={place}
              type="button"
              aria-pressed={style.place === place}
              onClick={() => set({ place })}
              className={`flex-1 py-1 rounded-md text-[12px] capitalize cursor-default ${style.place === place ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}
            >
              {place}
            </button>
          ))}
        </div>
        {style.place !== 'middle' && (
          <Range label={`From the ${style.place}`} value={style.margin} min={0} max={30} step={0.5} onChange={(margin) => set({ margin })} shown={`${style.margin.toFixed(1)} %`} />
        )}
      </div>

      <div className="flex flex-col gap-2.5 pb-2">
        <span className={sectionTitle}>Word being said</span>
        <Toggle
          label="Light it up"
          on={style.highlight}
          onChange={(highlight) => set({ highlight })}
          hint="Each word lights as the dub says it. The dub's words are measured once with ElevenLabs for this."
        />
        {style.highlight && (
          <>
            <div className={row}>
              <span className={label}>Its colour</span>
              <ColorPicker value={style.highlightColor} onChange={(highlightColor) => set({ highlightColor })} label="Colour of the word being said" />
            </div>
            <Toggle label="A little bigger" on={style.highlightPop} onChange={(highlightPop) => set({ highlightPop })} />
            <p aria-live="polite" className="text-[11px] leading-snug text-slate-500 flex items-start gap-1.5">
              {wordTiming.status === 'timing' ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 mt-px shrink-0 animate-spin" /> Measuring when each word is said (ElevenLabs)…
                </>
              ) : wordTiming.status === 'failed' ? (
                <>
                  <TriangleAlert className="w-3.5 h-3.5 mt-px shrink-0 text-amber-400" />
                  <span>
                    The words couldn't be measured, so they light by length for now.{' '}
                    <button type="button" onClick={wordTiming.retry} className="underline underline-offset-2 text-slate-300 hover:text-white cursor-default">
                      Try again
                    </button>
                  </span>
                </>
              ) : wordTiming.status === 'done' ? (
                'Words light when the dub says them.'
              ) : null}
            </p>
          </>
        )}
      </div>
    </div>
  );
};

const IN_CHOICES: { id: CaptionStyle['animIn']; label: string; hint: string }[] = [
  { id: 'none', label: 'None', hint: 'Shows at once' },
  { id: 'fade', label: 'Fade', hint: 'Fades in' },
  { id: 'pop', label: 'Pop', hint: 'Grows in from smaller' },
  { id: 'slide', label: 'Slide up', hint: 'Rises into place' },
  { id: 'words', label: 'Word by word', hint: 'Each word as the dub says it' },
];

/** The Motion panel: how captions come in and go, in the preview and the MP4 alike. */
export const CaptionMotionPanel: React.FC<{
  style: CaptionStyle;
  onChange: (style: CaptionStyle) => void;
  wordTiming: WordTimingState;
}> = ({ style, onChange, wordTiming }) => {
  const set = (patch: Partial<CaptionStyle>) => onChange({ ...style, ...patch });
  const sectionTitle = 'text-[10.5px] uppercase tracking-wide text-slate-500 font-semibold';
  return (
    <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-1 flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <span className={sectionTitle}>Coming in</span>
        <div className="grid grid-cols-2 gap-1.5">
          {IN_CHOICES.map((choice) => {
            const on = style.animIn === choice.id;
            return (
              <button
                key={choice.id}
                type="button"
                aria-pressed={on}
                onClick={() => set({ animIn: choice.id })}
                className={`group rounded-lg border px-2.5 py-2 text-left cursor-default ${on ? 'border-violet-400/70 bg-violet-500/15' : 'border-edge bg-slate-950/60 hover:border-slate-600'}`}
              >
                <span className="h-7 mb-1 flex items-center justify-center rounded-md bg-slate-900 overflow-hidden">
                  <span className={`text-[13px] font-bold ${on ? 'text-white' : 'text-slate-300'} motion-tile motion-${choice.id}`}>Aa बोल</span>
                </span>
                <span className={`block text-[12px] font-medium ${on ? 'text-violet-100' : 'text-slate-200'}`}>{choice.label}</span>
                <span className="block text-[10.5px] text-slate-500">{choice.hint}</span>
              </button>
            );
          })}
        </div>
        {style.animIn === 'words' && (
          <p aria-live="polite" className="text-[11px] leading-snug text-slate-500 flex items-start gap-1.5">
            {wordTiming.status === 'timing' ? (
              <>
                <Loader2 className="w-3.5 h-3.5 mt-px shrink-0 animate-spin" /> Measuring when each word is said (ElevenLabs)…
              </>
            ) : wordTiming.status === 'failed' ? (
              <>
                <TriangleAlert className="w-3.5 h-3.5 mt-px shrink-0 text-amber-400" />
                <span>
                  The words couldn't be measured, so they come in by length for now.{' '}
                  <button type="button" onClick={wordTiming.retry} className="underline underline-offset-2 text-slate-300 hover:text-white cursor-default">
                    Try again
                  </button>
                </span>
              </>
            ) : (
              "Words come in when the dub says them. The dub's words are measured once with ElevenLabs for this."
            )}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <span className={sectionTitle}>Going</span>
        <div role="group" aria-label="How captions go" className="flex bg-slate-950 border border-edge rounded-lg p-0.5 gap-0.5">
          {(['none', 'fade'] as const).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={style.animOut === id}
              onClick={() => set({ animOut: id })}
              className={`flex-1 py-1 rounded-md text-[12px] cursor-default ${style.animOut === id ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}
            >
              {id === 'none' ? 'At once' : 'Fade out'}
            </button>
          ))}
        </div>
      </div>

      {(style.animIn === 'fade' || style.animIn === 'pop' || style.animIn === 'slide' || style.animOut === 'fade') && (
        <Range
          label="How long it takes"
          value={style.animSeconds}
          min={0.1}
          max={1}
          step={0.05}
          onChange={(animSeconds) => set({ animSeconds })}
          shown={`${style.animSeconds.toFixed(2)} s`}
        />
      )}
      <p className="text-[11px] text-slate-500 leading-snug pb-2">The MP4 shows the same motion as the player.</p>
    </div>
  );
};

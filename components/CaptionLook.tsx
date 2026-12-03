import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Loader2, RotateCcw, TriangleAlert } from 'lucide-react';
import { Select } from './Select';
import { useLiveFrame } from './useLiveTime';
import type { ReviewClock } from './ReviewVideoPanel';
import {
  CAPTION_FONTS,
  CAPTION_PRESETS,
  DEFAULT_CAPTION_STYLE,
  captionFont,
  captionMotion,
  drawCaption,
  needsSaying,
  type CaptionPlace,
  type CaptionStyle,
} from '../services/captionStyle';
import { captionIndexAt, captionWordTimes, sayingWordAt, type SaidWord } from '../services/videoEdit';
import { drawTextItem, textMotion, type TextItem } from '../services/textOverlay';
import { cutPerson, drawBehindTexts, drawCutOut, framePlace, loadPersonCutout, personCutoutNow, type PersonMask } from '../services/personCutout';
import { centreAt, cropOrigin, cropSize, type VideoFrame } from '../services/videoFrame';

/** What the overlay needs to cut the speaker out of the picture for texts on T2. */
export interface PersonCut {
  /** The video element showing V1 now. */
  video: () => HTMLVideoElement | null;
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

/** The picture's place in a box it is fitted into whole (object-contain), in px. */
const fitted = (boxW: number, boxH: number, aspect: number) => {
  if (!(boxW > 0 && boxH > 0 && aspect > 0)) return { x: 0, y: 0, w: boxW, h: boxH };
  const w = Math.min(boxW, boxH * aspect);
  const h = w / aspect;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
};

/**
 * The captions drawn over the picture. It draws again only when the caption
 * or the word being said changes, or the style or the size does, so playing
 * costs nothing between words.
 */
export const CaptionOverlay: React.FC<{
  captions: { start: number; end: number; text: string }[];
  /** The dub's words in time order, for the word being said. */
  words: SaidWord[];
  style: CaptionStyle;
  clock: ReviewClock;
  /** The picture's width over its height; until known, 16:9. */
  aspect: number | null;
  /** Safe area guides: the action-safe and title-safe frames (5 % and 10 % in from each edge). */
  guides?: boolean;
  /** Rule-of-thirds lines over the picture, to place things by. */
  thirds?: boolean;
  /** Text over the picture (the Text tab), drawn over the captions. */
  texts?: TextItem[];
  /** The text picked in the Text tab: framed, and dragged on the picture to move it. */
  selectedTextId?: string | null;
  /** A text dragged to a new centre (0–1 across and down); `done` when the drag ends. */
  onTextDrag?: (id: string, x: number, y: number, done: boolean) => void;
  /** How far the Program is zoomed: a pointer's move on screen is this much larger than on the picture. */
  zoom?: number;
  /** For texts behind the person: the picture to cut them from. */
  person?: PersonCut;
}> = ({ captions, words, style, clock, aspect, guides = false, thirds = false, texts = [], selectedTextId = null, onTextDrag, zoom = 1, person }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [fontsReady, setFontsReady] = useState(0);
  const drawn = useRef('');
  const time = useRef(clock.currentTime);
  /** Where the picked text is drawn now, in px of the picture, for its frame and its drag. */
  const [pickedBox, setPickedBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  /** The last cut and the frame it was made from, so a paused picture is cut once. */
  const lastCut = useRef<{ video: HTMLVideoElement; t: number; mask: PersonMask | null } | null>(null);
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

  const draw = (t: number, force = false) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const index = captionIndexAt(captions, t);
    const cue = index >= 0 ? captions[index] : null;
    const saying = cue && needsSaying(style) ? sayingWordAt(captionWordTimes(cue, words), t) : -1;
    const motion = cue ? captionMotion(style, cue, t) : { inShare: 1, outShare: 0 };
    // While paused, the picked text shows whole, so it can be seen as it is edited; playing, it moves as in the MP4.
    const onScreen = texts
      .filter((item) => item.start <= t && t < item.end)
      .map((item) => ({ item, motion: !clock.isPlaying && item.id === selectedTextId ? { inShare: 1, outShare: 0, loopPhase: 0 } : textMotion(item, t) }));
    const behind = onScreen.filter(({ item }) => item.behind);
    // The frame the person is cut from: the one the video shows now.
    let cutFrom: HTMLVideoElement | null = null;
    let cutKey = '';
    if (behind.length > 0 && person?.on) {
      cutFrom = person.video();
      if (cutFrom !== listening.current) {
        listening.current?.removeEventListener('seeked', onSeeked.current);
        listening.current?.removeEventListener('loadeddata', onSeeked.current);
        cutFrom?.addEventListener('seeked', onSeeked.current);
        cutFrom?.addEventListener('loadeddata', onSeeked.current);
        listening.current = cutFrom;
      }
      cutKey = cutFrom && cutFrom.readyState >= 2 ? `${cutFrom.currentTime.toFixed(3)}:${person.showCut}` : 'none';
    }
    // Drawn again only when what shows changes: the caption, the word, a text, a step of their motion, or the frame a text is cut from.
    const key =
      `${index}:${saying}:${Math.round(motion.inShare * 40)}:${Math.round(motion.outShare * 40)}` +
      onScreen.map(({ item, motion: m }) => `|${item.id}:${Math.round(m.inShare * 40)}:${Math.round(m.outShare * 40)}:${Math.round(m.loopPhase * 60)}`).join('') +
      `|p${cutKey}`;
    if (!force && key === drawn.current) return;
    drawn.current = key;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let mask: PersonMask | null = null;
    if (cutFrom && cutFrom.readyState >= 2 && cutFrom.videoWidth > 0) {
      const known = lastCut.current;
      if (known && known.video === cutFrom && known.t === cutFrom.currentTime) mask = known.mask;
      else {
        const segmenter = personCutoutNow();
        if (!segmenter) {
          void loadPersonCutout()
            .then(() => setCutReady((n) => n + 1))
            .catch(() => undefined);
        } else {
          mask = cutPerson(segmenter, cutFrom, cutFrom.videoWidth, cutFrom.videoHeight);
          lastCut.current = { video: cutFrom, t: cutFrom.currentTime, mask };
        }
      }
    }
    // The Frame's window at this moment, so the cut lines up with the cropped picture.
    const vs = person?.videoSize ?? null;
    const crop = vs && person && person.frame.ratio !== 'source' ? cropSize(vs, person.frame.ratio) : null;
    const win = vs && crop && person ? { ...cropOrigin(vs, crop, centreAt(person.frame, t)), width: crop.width, height: crop.height } : null;
    const place = framePlace(canvas.width, canvas.height, vs, win);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let picked: { x: number; y: number; w: number; h: number } | null = null;
    const ratio = canvas.width / Math.max(1, canvas.clientWidth || canvas.width);
    // Under the person (T2), the person's tint when asked, then the captions and T1 over everything.
    const behindBoxes = drawBehindTexts(ctx, behind, mask, place);
    if (mask && person?.showCut) drawCutOut(ctx, mask, place);
    const pickedBehind = selectedTextId ? behindBoxes.get(selectedTextId) : undefined;
    if (pickedBehind) picked = { x: pickedBehind.x / ratio, y: pickedBehind.y / ratio, w: pickedBehind.w / ratio, h: pickedBehind.h / ratio };
    if (cue) drawCaption(ctx, cue.text, style, canvas.width, canvas.height, saying, motion);
    for (const { item, motion: m } of onScreen) {
      if (item.behind) continue;
      const drawnBox = drawTextItem(ctx, item, canvas.width, canvas.height, m);
      if (item.id === selectedTextId && drawnBox) picked = { x: drawnBox.x / ratio, y: drawnBox.y / ratio, w: drawnBox.w / ratio, h: drawnBox.h / ratio };
    }
    setPickedBox((prev) =>
      prev && picked && Math.abs(prev.x - picked.x) < 0.5 && Math.abs(prev.y - picked.y) < 0.5 && Math.abs(prev.w - picked.w) < 0.5 && Math.abs(prev.h - picked.h) < 0.5
        ? prev
        : picked
    );
  };
  drawRef.current = draw;

  // Size, style or captions changed: the canvas is set again and drawn now.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(pic.w * ratio));
    canvas.height = Math.max(1, Math.round(pic.h * ratio));
    draw(time.current, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pic.w, pic.h, style, captions, words, fontsReady, texts, selectedTextId, clock.isPlaying, cutReady, person?.on, person?.showCut, person?.frame, person?.videoSize]);

  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, (t) => {
    time.current = t;
    draw(t);
  });

  return (
    <div ref={boxRef} className="pointer-events-none absolute inset-0">
      <canvas ref={canvasRef} className="absolute" style={{ left: pic.x, top: pic.y, width: pic.w, height: pic.h }} />
      {guides && (
        <div aria-hidden="true" className="absolute" style={{ left: pic.x, top: pic.y, width: pic.w, height: pic.h }}>
          <span className="absolute inset-[5%] rounded-sm border border-dashed border-amber-300/55" />
          <span className="absolute inset-[10%] rounded-sm border border-dashed border-white/25" />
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
      {pickedBox && selectedTextId && onTextDrag && (
        <div
          role="button"
          tabIndex={-1}
          aria-label="Drag to move the text"
          title="Drag to move the text"
          className="pointer-events-auto absolute rounded-sm outline outline-2 outline-violet-400 outline-offset-4 cursor-move touch-none"
          style={{ left: pic.x + pickedBox.x, top: pic.y + pickedBox.y, width: pickedBox.w, height: pickedBox.h }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            const item = texts.find((t) => t.id === selectedTextId);
            if (!item || pic.w <= 0 || pic.h <= 0) return;
            e.preventDefault();
            const start = { cx: e.clientX, cy: e.clientY, x: item.x, y: item.y };
            const target = e.currentTarget;
            target.setPointerCapture(e.pointerId);
            const at = (ev: PointerEvent) => ({
              x: Math.min(1, Math.max(0, start.x + (ev.clientX - start.cx) / zoom / pic.w)),
              y: Math.min(1, Math.max(0, start.y + (ev.clientY - start.cy) / zoom / pic.h)),
            });
            const move = (ev: PointerEvent) => {
              const p = at(ev);
              onTextDrag(item.id, p.x, p.y, false);
            };
            const up = (ev: PointerEvent) => {
              target.removeEventListener('pointermove', move);
              target.removeEventListener('pointerup', up);
              const p = at(ev);
              onTextDrag(item.id, p.x, p.y, true);
            };
            target.addEventListener('pointermove', move);
            target.addEventListener('pointerup', up);
          }}
        >
          <span className="absolute -left-1.5 -top-1.5 w-2.5 h-2.5 rounded-sm bg-white" />
          <span className="absolute -right-1.5 -bottom-1.5 w-2.5 h-2.5 rounded-sm bg-white" />
        </div>
      )}
    </div>
  );
};

/** Where the dub's word times stand, for the highlight. */
export type WordTimingState = { status: 'idle' | 'timing' | 'done' | 'failed'; retry: () => void };

const label = 'text-[11.5px] text-slate-400';
const row = 'flex items-center justify-between gap-3';
const swatch = 'w-8 h-7 rounded-md border border-edge bg-transparent cursor-default p-0.5';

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
    <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-indigo-500" aria-label={text} />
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
          <Select
            value={style.font}
            onChange={(font) => set({ font })}
            ariaLabel="Caption font"
            size="sm"
            className="w-44"
            options={CAPTION_FONTS.map((font) => ({ value: font, label: font }))}
          />
        </div>
        <Range label="Size" value={style.size} min={2.5} max={12} step={0.1} onChange={(size) => set({ size })} shown={`${style.size.toFixed(1)} %`} />
        <Toggle label="Bold" on={style.bold} onChange={(bold) => set({ bold })} />
        <div className={row}>
          <span className={label}>Colour</span>
          <input type="color" value={style.color} onChange={(e) => set({ color: e.target.value })} aria-label="Text colour" className={swatch} />
        </div>
        <Range label="Outline" value={style.outline} min={0} max={12} step={0.5} onChange={(outline) => set({ outline })} shown={style.outline > 0 ? `${style.outline}` : 'none'} />
        {style.outline > 0 && (
          <div className={row}>
            <span className={label}>Outline colour</span>
            <input type="color" value={style.outlineColor} onChange={(e) => set({ outlineColor: e.target.value })} aria-label="Outline colour" className={swatch} />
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
              <input type="color" value={style.boxColor} onChange={(e) => set({ boxColor: e.target.value })} aria-label="Box colour" className={swatch} />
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
              <input type="color" value={style.highlightColor} onChange={(e) => set({ highlightColor: e.target.value })} aria-label="Colour of the word being said" className={swatch} />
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

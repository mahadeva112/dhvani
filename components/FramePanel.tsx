import React, { useContext, useLayoutEffect, useMemo, useRef } from 'react';
import { Crop, Diamond, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { ReviewPicture, V1RunsContext, type ReviewClock, type ReviewVideo } from './ReviewVideoPanel';
import { ReframeRow, type Reframer } from './AutoTools';
import { useLiveFrame } from './useLiveTime';
import { FRAME_RATIOS, centreAt, cropOrigin, cropSize, setKeyAt, type FrameRatio, type VideoFrame } from '../services/videoFrame';
import { windowAt, looksAt, lookMath, noiseAt, type VideoLook } from '../services/videoLooks';
import { fadeLevel, type PlacedFade } from '../services/v1Fades';
import { cutFxCss, GLITCH_V1, type CutFx } from '../services/cutFx';
import { LookFilters } from './LookPanels';
import { GradeContext, GradePicture, type GradeNow, type GradePictureHandle } from './GradePicture';
import { gradeGl, type Place } from '../services/gradeGl';
import { groundOf, needsCard, passesAt, placeAfter, placeIn } from '../services/gradePreview';
import { PersonGrade } from './PersonGrade';
import { VideoEffects, type EffectSpan, type VideoEffectsHandle } from './VideoEffects';
import { v1Joins } from '../services/joins';
import { heldFrame, heldWith } from '../services/joinStills';
import { SmoothCutLayer, type SmoothCut } from './SmoothCuts';
import { personPasses } from '../services/personLook';
import { masksOn } from '../services/clipMasks';
import { v1SourceTime, type V1Fx } from '../services/v1Fx';
import { sourceAt } from '../services/v1Runs';
import { hasKeys, isMoved, moveCss, transformAt, type ClipKeys, type ClipTransform } from '../services/videoEdit';

const NO_CUT_FX: CutFx[] = [];
const NO_FADES: PlacedFade[] = [];
const WHOLE_FRAME: Place = [1, 0, 0, 1, 0, 0];
const NO_REMOVED: { start: number; end: number }[] = [];

/*
 * Video edit's Frame: the picture cut to another shape, and the Frame tab
 * that sets it. The preview shows only the kept window, moved on the
 * player's clock without drawing the window again (as the MP4 will have it).
 */

/**
 * The picture through the Frame's window: the whole video moved under a box
 * of the window's shape, every frame while playing. `children` (the
 * captions) are laid over the window itself. `looks` colour the video and
 * the clips (not the children) with the look at the playhead. `move` (V1
 * Transform) zooms, turns and moves the video alone in the frame, on black.
 */
export const FramedPicture: React.FC<{
  video: ReviewVideo;
  clock: ReviewClock;
  frame: VideoFrame;
  videoSize: { width: number; height: number } | null;
  onAspect: (aspect: number) => void;
  insert?: React.ReactNode;
  /** Clips that keep their own colour: over the looks, under the cut effects. */
  insertOver?: React.ReactNode;
  looks?: VideoLook[];
  move?: ClipTransform | null;
  /** V1's keyframes (the dub's clock): the move then changes as the video plays. */
  moveKeys?: ClipKeys | null;
  children?: React.ReactNode;
  /** V1 turned off: the video keeps its time but is not drawn (black under the clips). */
  pictureOff?: boolean;
  /** A|B (pack 7): the look on the right half only, the left as it was. */
  compare?: boolean;
  /** Effects on V1's cuts: the picture whips, zooms, flashes or dips round each. */
  cutFx?: CutFx[];
  /** Stretches of V1 left out: a cut round one has its two sides at the ends of it. */
  removed?: readonly { start: number; end: number }[];
  /** V1's effects over stretches of it, on the video alone. */
  fx?: V1Fx[];
  /** V1's fades, on its own picture: what is over it stays. */
  fades?: PlacedFade[];
  /** Grows as the person is cut out of V1's frames ahead of play. */
  personVersion?: number;
  /** V1's Smooth Cuts, with the frames made for them. */
  smoothCuts?: SmoothCut[];
  /** Stretches of V1 that play from their render, laid over V1's own picture; none of what is in them is drawn again. */
  rendered?: { node: React.ReactNode; spans: { start: number; end: number }[] } | null;
}> = ({ video, clock, frame, videoSize, onAspect, insert, insertOver, looks = [], move = null, moveKeys = null, children, pictureOff = false, compare = false, cutFx = NO_CUT_FX, removed = NO_REMOVED, fx, fades = NO_FADES, personVersion = 0, smoothCuts = [], rendered = null }) => {
  const smooth = useRef<{ draw: (t: number) => ImageBitmap | null }>(null);
  const smoothUp = useRef<ImageBitmap | null>(null);
  const runs = useContext(V1RunsContext);
  const smoothing = smoothCuts.length > 0 && !pictureOff && <SmoothCutLayer ref={smooth} cuts={smoothCuts} />;
  const off = pictureOff ? ' invisible' : '';
  const keyed = hasKeys(moveKeys);
  const moveAt = (t: number) => moveCss(transformAt(move ?? { zoom: 1, x: 0, y: 0, rotation: 0 }, moveKeys, t));
  const moved = keyed ? moveAt(clock.currentTime) : move && isMoved(move) ? moveCss(move) : null;
  const mover = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const graded = useRef<HTMLDivElement>(null);
  /** Round the graded picture and what keeps its own colour: the cut effects are on both. */
  const whole = useRef<HTMLDivElement>(null);
  const prefix = useRef(`lk${Math.random().toString(36).slice(2, 8)}`).current;
  // One the graphics card draws needs no filter while no clip is there to be coloured by the page.
  const laid = Boolean(insert);
  const defs = useMemo(() => looks.filter((l) => !l.only && (laid || !gradeGl() || !needsCard(l))).map((l) => ({ id: `${prefix}-${l.id}`, math: lookMath(l),window:l.window })), [looks, prefix, laid]);
  // While the graphics card draws the looks (services/gradePreview.ts), only their sharpen, vignette and grain are left to the page.
  const card = useRef<GradePictureHandle>(null);
  const fxDefs = useMemo(
    () => looks.flatMap((l) => {
      const fx = l.only || !l.fx ? undefined : lookMath({ look: 'grade', strength: l.strength, fx: l.fx }).fx;
      return fx ? [{ id: `${prefix}-${l.id}-fx`, math: { ...lookMath({ look: 'grade', strength: 0 }), fx } }] : [];
    }),
    [looks, prefix]
  );
  const shape: [number, number] = videoSize ? (frame.ratio === 'source' ? [videoSize.width, videoSize.height] : [cropSize(videoSize, frame.ratio).width, cropSize(videoSize, frame.ratio).height]) : [16, 9];
  const byCard = (t: number) => (videoSize ? passesAt(looks, t) : null);
  const nearFilter = (t: number) => looksAt(looks, t).filter((l) => !l.only && l.strength > 0).map((l) => `url(#${prefix}-${l.id})`).join(' ');
  const gradeNow = useMemo<GradeNow>(() => ({ passes: (t) => (gradeGl() ? byCard(t) : null), filter: nearFilter, shape, split: compare ? 0.5 : 0 }), [looks, prefix, shape[0], shape[1], compare]);
  // Looks on the person alone, or on what is behind them, go on the video itself, under the clips.
  const passes = useMemo(
    () => (pictureOff ? [] : (rendered?.spans ?? []).reduce((list, r) => list.flatMap((p) => (p.end <= r.start || p.start >= r.end ? [p] : [{ ...p, end: Math.min(p.end, r.start) }, { ...p, start: Math.max(p.start, r.end) }].filter((x) => x.end - x.start > 1e-3))), personPasses(looks))),
    [looks, pictureOff, rendered?.spans]
  );
  // Motion's effects on stretches of V1, on its picture before anything else is.
  const drawn = useRef<VideoEffectsHandle>(null);
  const spans = useMemo(() => {
    if (pictureOff) return [];
    const all = (fx ?? []).flatMap((e) => {
      const on = e.effects?.some((x) => x.enabled !== false) ? e.effects : undefined;
      const masks = masksOn(e.masks) ? e.masks : undefined;
      return on || masks ? [{ start: e.start, end: e.end, effects: on ?? [], from: e.effectsFrom ?? 0, ...(masks && { masks, masksFrom: e.masksFrom ?? 0, bg: e.bg }) }] : [];
    });
    // Transitions of both pictures on V1's cuts, over whatever effects are there.
    const joins = v1Joins(cutFx, removed, fx).map((j): EffectSpan => {
      const e = j.fx;
      const by = e ? j.start - e.start : 0;
      return {
        start: j.start,
        end: j.end,
        effects: e?.effects?.filter((x) => x.enabled !== false) ?? [],
        from: (e?.effectsFrom ?? 0) + by,
        ...(masksOn(e?.masks) && { masks: e!.masks, masksFrom: (e!.masksFrom ?? 0) + by, bg: e!.bg }),
        join: {
          join: j.join,
          at: j.at,
          held: () => {
            const moment = sourceAt(runs, j.held.t);
            const frame = moment === null ? null : heldFrame({ url: video.url, t: moment });
            return frame && heldWith(frame, j.held.effects, j.held.from);
          },
        },
      };
    });
    const under = joins.reduce(
      (list, j) => list.flatMap((s) => (s.end <= j.start || s.start >= j.end ? [s] : [{ ...s, end: Math.min(s.end, j.start) }, { ...s, start: Math.max(s.start, j.end), from: s.from + Math.max(0, j.end - s.start), ...(s.masks && { masksFrom: (s.masksFrom ?? 0) + Math.max(0, j.end - s.start) }) }].filter((p) => p.end - p.start > 1e-3))),
      all as EffectSpan[]
    );
    // A stretch that plays from its render has all of them in it.
    return (rendered?.spans ?? []).reduce(
      (list, r) => list.flatMap((s) => (s.end <= r.start || s.start >= r.end ? [s] : [{ ...s, end: Math.min(s.end, r.start) }, { ...s, start: Math.max(s.start, r.end), from: s.from + Math.max(0, r.end - s.start), ...(s.masks && { masksFrom: (s.masksFrom ?? 0) + Math.max(0, r.end - s.start) }) }].filter((p) => p.end - p.start > 0.001))),
      [...under, ...joins].sort((a, b) => a.start - b.start)
    );
  }, [fx, pictureOff, rendered?.spans, cutFx, removed, runs, video.url]);
  const effects = spans.length > 0 && <VideoEffects ref={drawn} spans={spans} clock={clock} moment={(t) => sourceAt(runs, v1SourceTime(fx, t).t)} over={() => smoothUp.current} video={() => mover.current?.querySelector<HTMLVideoElement>('video:not([data-standby])') ?? null} />;
  const person = passes.length > 0 && <PersonGrade passes={passes} clock={clock} url={video.url} version={personVersion} over={() => drawn.current?.picture() ?? smoothUp.current} video={() => mover.current?.querySelector<HTMLVideoElement>('video:not([data-standby])') ?? null} aspect={videoSize ? videoSize.width / videoSize.height : undefined} />;
  const cropped = frame.ratio !== 'source' && videoSize;
  const crop = videoSize ? cropSize(videoSize, frame.ratio) : null;
  const lastTime = useRef(clock.currentTime);
  /** Where V1's own picture lies in the frame: moved by its transform, and cut by the Frame's window. */
  const v1Place = (t: number): Place => {
    if (!videoSize) return WHOLE_FRAME;
    const at = transformAt(move ?? { zoom: 1, x: 0, y: 0, rotation: 0 }, moveKeys, t);
    const moves = placeIn(shape[0], shape[1], shape[0], shape[1], at);
    if (!cropped || !crop) return moves;
    const { left, top } = cropOrigin(videoSize, crop, centreAt(frame, t));
    return placeAfter(moves, [videoSize.width / crop.width, 0, 0, videoSize.height / crop.height, -left / crop.width, -top / crop.height]);
  };
  const place = (t: number) => {
    lastTime.current = t;
    smoothUp.current = smooth.current?.draw(t) ?? null;
    if (keyed && mover.current) mover.current.style.transform = moveAt(t);
    const level = fades.length > 0 ? fadeLevel(fades, t) : 1;
    const passes = pictureOff ? null : byCard(t);
    // The card's picture is drawn dark by itself: a fade is under the looks, as in the MP4.
    card.current?.draw(passes, passes ? v1Place(t) : WHOLE_FRAME, level, compare ? 0.5 : 0, clock.isPlaying, passes && noiseAt(looks, t));
    // Its first frame may come a moment later (a seek): what is round it is as it will be.
    const exact = Boolean(passes && gradeGl());
    if (mover.current) {
      const dark = level < 0.999 && !exact ? `brightness(${level.toFixed(3)})` : '';
      if (mover.current.style.filter !== dark) mover.current.style.filter = dark;
    }
    if (graded.current && whole.current) {
      // Looks one over another (an adjustment clip over a grade) each draw on what the one before made, as the MP4 does.
      const on = looksAt(looks, t).filter((l) => !l.only);
      for (const look of on) if(look.window){
        const mask=document.getElementById(prefix+'-'+look.id+'-window')
        const p=windowAt(look.window,t-look.start)
        mask?.setAttribute('x',String(p.x-look.window.w/2));mask?.setAttribute('y',String(p.y-look.window.h/2))
      }
      const fx = cutFx.length ? cutFxCss(cutFx, t, graded.current.offsetWidth || undefined) : null;
      // A glitch cut: its colour split, red one way and blue the other.
      if (fx?.split) {
        document.querySelector(`#${GLITCH_V1} [data-fx="red"]`)?.setAttribute('dx', fx.split.toFixed(1));
        document.querySelector(`#${GLITCH_V1} [data-fx="blue"]`)?.setAttribute('dx', (-fx.split).toFixed(1));
      }
      const filter = exact ? on.filter((look) => fxDefs.some((d) => d.id === `${prefix}-${look.id}-fx`)).map((look) => `url(#${prefix}-${look.id}-fx)`).join(' ') : on.filter((look) => look.strength > 0).map((look) => `url(#${prefix}-${look.id})`).join(' ');
      graded.current.style.setProperty('--ground', exact && passes ? groundOf(passes) : '#000');
      if (graded.current.style.filter !== filter) graded.current.style.filter = filter;
      const over = fx?.filter ?? '';
      if (whole.current.style.filter !== over) whole.current.style.filter = over;
      const zoom = fx?.transform ?? '';
      if (whole.current.style.transform !== zoom) whole.current.style.transform = zoom;
    }
    if (!inner.current || !cropped || !crop || !videoSize) return;
    const { left, top } = cropOrigin(videoSize, crop, centreAt(frame, t));
    inner.current.style.transform = `translate(${(-left / videoSize.width) * 100}%, ${(-top / videoSize.height) * 100}%)`;
  };
  useLiveFrame(clock.currentTime, clock.isPlaying, clock.getLiveTime, place);
  // The window moved or changed shape while paused: put it there now, not at the next tick.
  useLayoutEffect(() => place(lastTime.current));
  if (!cropped || !crop || !videoSize) {
    return (
      <>
        {defs.length > 0 && <LookFilters defs={defs} split={compare} aspect={videoSize ? videoSize.width / videoSize.height : undefined} />}
        {fxDefs.length > 0 && <LookFilters defs={fxDefs} split={compare} aspect={videoSize ? videoSize.width / videoSize.height : undefined} />}
        {cutFx.some((f) => f.kind === 'glitch') && <GlitchV1Filter />}
        {/* The picture in a box of its own shape (the MP4's frame): a share of it is a share of the MP4, for looks' windows, cut effects and V1's moves alike. */}
        <div className="absolute inset-0 grid place-items-center [container-type:size]">
          <div
            ref={whole}
            className={videoSize ? 'relative' : 'absolute inset-0'}
            style={videoSize ? { width: `min(100cqw, ${(videoSize.width / videoSize.height) * 100}cqh)`, aspectRatio: `${videoSize.width} / ${videoSize.height}` } : undefined}
          >
            <div ref={graded} className="absolute inset-0">
              <div className={`absolute inset-0 rounded-md ${moved ? 'overflow-hidden bg-[var(--ground,#000)]' : ''}`}>
                <div ref={mover} className="absolute inset-0" style={moved && !keyed ? { transform: moved } : undefined}>
                  <ReviewPicture video={video} {...clock} fx={fx} onAspect={onAspect} className={`w-full h-full${moved ? '' : ' rounded-md'}${off}`} />
                  {smoothing}
                  {effects}
                  {person}
                  {!pictureOff && rendered?.node}
                  <GradePicture ref={card} box={() => mover.current} />
                </div>
              </div>
              {videoSize && <GradeContext.Provider value={gradeNow}>{insert}</GradeContext.Provider>}
            </div>
            {videoSize && insertOver}
          </div>
        </div>
        {children}
      </>
    );
  }
  return (
    <div className="absolute inset-0 grid place-items-center [container-type:size]">
      <div className="relative overflow-hidden rounded-md bg-black shadow-[0_0_0_1px_rgba(167,139,250,.35)]" style={{ width: `min(100cqw, ${(crop.width / crop.height) * 100}cqh)`, aspectRatio: `${crop.width} / ${crop.height}` }}>
        {defs.length > 0 && <LookFilters defs={defs} split={compare} aspect={crop.width / crop.height} />}
        {fxDefs.length > 0 && <LookFilters defs={fxDefs} split={compare} aspect={crop.width / crop.height} />}
        {cutFx.some((f) => f.kind === 'glitch') && <GlitchV1Filter />}
        <div ref={whole} className="absolute inset-0">
        <div ref={graded} className={`absolute inset-0 ${moved ? 'bg-[var(--ground,#000)]' : ''}`}>
          <div ref={mover} className="absolute inset-0" style={moved && !keyed ? { transform: moved } : undefined}>
            <div
              ref={inner}
              className="absolute left-0 top-0"
              style={{ width: `${(videoSize.width / crop.width) * 100}%`, height: `${(videoSize.height / crop.height) * 100}%` }}
            >
              <ReviewPicture video={video} {...clock} fx={fx} onAspect={onAspect} className={`w-full h-full${off}`} />
              {smoothing}
              {effects}
              {person}
              {!pictureOff && rendered?.node}
              <GradePicture ref={card} box={() => inner.current} />
            </div>
          </div>
          <GradeContext.Provider value={gradeNow}>{insert}</GradeContext.Provider>
        </div>
          {insertOver}
        </div>
        {children}
      </div>
    </div>
  );
};

/** 62.5 -> "1:02.5" */
const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${(Math.max(0, s) % 60).toFixed(1).padStart(4, '0')}`;

const SHAPE: Record<FrameRatio, React.CSSProperties> = {
  source: { width: 26, height: 15 },
  '9:16': { width: 11, height: 20 },
  '1:1': { width: 17, height: 17 },
  '4:5': { width: 15, height: 19 },
};

/**
 * The Frame, opened from the shape chip over the Program: the shape, where
 * the window sits (drag it on the small picture, or the sliders), and
 * keyframes for it to glide between, on a strip as long as the video.
 */
export const FramePanel: React.FC<{
  frame: VideoFrame;
  onChange: (frame: VideoFrame) => void;
  videoSize: { width: number; height: number } | null;
  playhead: number;
  /** How long the video is, for the keyframe strip. */
  total: number;
  /** A still of the video under the window. */
  still: string | null;
  onSeek: (t: number) => void;
  /** Auto reframe (pack 8): keyframes that follow the speaker. */
  follow?: Reframer;
}> = ({ frame, onChange, videoSize, playhead, total, still, onSeek, follow }) => {
  const crop = videoSize ? cropSize(videoSize, frame.ratio) : null;
  const across = Boolean(videoSize && crop && crop.width < videoSize.width);
  const down = Boolean(videoSize && crop && crop.height < videoSize.height);
  const centre = centreAt(frame, playhead);
  // With keyframes, moving the window sets the keyframe at the playhead; without, it moves the window for the whole video.
  const move = (patch: Partial<{ x: number; y: number }>) => {
    const next = { ...centre, ...patch };
    onChange(frame.keys.length > 0 ? setKeyAt(frame, playhead, next) : { ...frame, ...next });
  };
  const keyHere = frame.keys.find((k) => Math.abs(k.t - playhead) < 0.04) ?? null;
  const range = (label: string, value: number, change: (v: number) => void) => (
    <label className="flex flex-col gap-1">
      <span className="flex justify-between text-[11.5px]">
        <span className="text-slate-400">{label}</span>
        <span className="font-mono text-slate-100 tabular-nums">{Math.round(value * 100)} %</span>
      </span>
      <input type="range" min={0} max={1} step={0.005} value={value} onChange={(e) => change(Number(e.target.value))} aria-label={label} className="w-full accent-violet-500" />
    </label>
  );
  // The window on the small picture, in shares of it.
  const win =
    videoSize && crop
      ? (() => {
          const o = cropOrigin(videoSize, crop, centre);
          return { left: o.left / videoSize.width, top: o.top / videoSize.height, width: crop.width / videoSize.width, height: crop.height / videoSize.height };
        })()
      : null;
  const dragWindow = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !win) return;
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const go = (cx: number, cy: number) => {
      const patch: Partial<{ x: number; y: number }> = {};
      if (across) patch.x = Math.min(1, Math.max(0, (cx - box.left) / box.width));
      if (down) patch.y = Math.min(1, Math.max(0, (cy - box.top) / box.height));
      move(patch);
    };
    go(e.clientX, e.clientY);
    const onMove = (ev: PointerEvent) => go(ev.clientX, ev.clientY);
    const up = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };
  const share = (t: number) => `${Math.min(100, Math.max(0, (t / Math.max(0.001, total)) * 100))}%`;
  const aspect = videoSize ? videoSize.width / videoSize.height : 16 / 9;
  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-2 px-4 pt-3.5 pb-2.5">
        <Crop className="w-4 h-4 text-violet-300" />
        <span className="text-[13px] font-semibold text-slate-50">Frame</span>
        <span className="text-[11px] text-slate-500">the MP4's shape</span>
        <span className="flex-1" />
        {(frame.ratio !== 'source' || frame.keys.length > 0) && (
          <button
            type="button"
            onClick={() => onChange({ ratio: 'source', x: 0.5, y: 0.5, keys: [] })}
            className="text-[11px] text-slate-400 hover:text-slate-100 flex items-center gap-1 cursor-default"
            title="Back to the video's own shape, centred, no keyframes"
          >
            <RotateCcw className="w-3 h-3" /> Reset
          </button>
        )}
      </div>
      <div className="px-4 grid grid-cols-4 gap-2" role="group" aria-label="Shape">
        {FRAME_RATIOS.map((r) => {
          const on = frame.ratio === r.id;
          return (
            <button
              key={r.id}
              type="button"
              aria-pressed={on}
              onClick={() => onChange({ ...frame, ratio: r.id })}
              title={r.hint}
              className={`rounded-xl border px-1 pt-2.5 pb-2 flex flex-col items-center gap-1.5 cursor-default ${on ? 'border-violet-400/80 bg-violet-500/15' : 'border-edge bg-[#0f1013] hover:border-slate-500'}`}
            >
              <span className={`border-2 rounded-[3px] ${on ? 'border-violet-300' : 'border-slate-500'}`} style={SHAPE[r.id]} />
              <span className={`text-[12px] font-semibold ${on ? 'text-violet-100' : 'text-slate-200'}`}>{r.id === 'source' ? 'Original' : r.label}</span>
              <span className="text-[10px] text-slate-400 leading-tight text-center">{r.id === 'source' ? (videoSize ? `${videoSize.width}×${videoSize.height}` : 'as filmed') : r.hint.split(',')[0]}</span>
            </button>
          );
        })}
      </div>

      {frame.ratio === 'source' || !win ? (
        <p className="mx-4 mt-3 text-[11.5px] text-slate-500">The MP4 keeps the video's own shape. Pick 9:16, 1:1 or 4:5 to cut it for phones.</p>
      ) : (
        <>
          <div className="mx-4 mt-3 rounded-xl border border-edge bg-[#0f1013] p-3 flex gap-3">
            <div
              role="slider"
              aria-label="Where the window is: drag it"
              aria-valuenow={Math.round((across ? centre.x : centre.y) * 100)}
              tabIndex={-1}
              onPointerDown={dragWindow}
              title="Drag to move the window"
              className="relative w-[150px] shrink-0 rounded-md overflow-hidden bg-black cursor-move touch-none select-none"
              style={{ aspectRatio: `${aspect}` }}
            >
              {still && <img src={still} alt="" draggable={false} className="absolute inset-0 w-full h-full object-cover" />}
              <span className="absolute inset-0 bg-black/55" />
              <span
                className="absolute border-2 border-amber-300 rounded-[2px] overflow-hidden"
                style={{ left: `${win.left * 100}%`, top: `${win.top * 100}%`, width: `${win.width * 100}%`, height: `${win.height * 100}%` }}
              >
                {still && (
                  <img
                    src={still}
                    alt=""
                    draggable={false}
                    className="absolute max-w-none"
                    style={{ width: `${100 / win.width}%`, height: `${100 / win.height}%`, left: `${(-win.left / win.width) * 100}%`, top: `${(-win.top / win.height) * 100}%` }}
                  />
                )}
              </span>
            </div>
            <div className="flex-1 min-w-0 flex flex-col justify-center gap-2">
              {across && range('Across', centre.x, (x) => move({ x }))}
              {down && range('Down', centre.y, (y) => move({ y }))}
              {crop && (
                <span className="text-[10.5px] text-slate-500">
                  Keeps <span className="font-mono text-slate-300">{crop.width}×{crop.height}</span>
                  {frame.keys.length > 0 ? ` · at ${clock(playhead)}` : ''}
                </span>
              )}
            </div>
          </div>

          <div className="mx-4 mt-2 rounded-xl border border-edge bg-[#0f1013] p-3 flex flex-col gap-2.5">
            <span className="flex items-center justify-between text-[12px]">
              <span className="flex items-center gap-1.5 text-slate-200">
                <Diamond className="w-3.5 h-3.5 text-amber-300" /> Move it over time
              </span>
              <span className="text-[11px] text-slate-500">
                {frame.keys.length === 0 ? 'stays put' : `${frame.keys.length} keyframe${frame.keys.length === 1 ? '' : 's'} · glides`}
              </span>
            </span>
            <div className="relative h-7 rounded-md bg-[#16171b] border border-edge" aria-label="Keyframes along the video">
              <span className="absolute left-2 right-2 top-1/2 h-px bg-slate-700" />
              <div className="absolute inset-y-0 left-2 right-2">
                {frame.keys.map((k) => (
                  <button
                    key={k.t}
                    type="button"
                    onClick={() => onSeek(k.t)}
                    title={`${clock(k.t)}: click to go there`}
                    aria-label={`Keyframe at ${clock(k.t)}`}
                    className={`absolute top-1/2 -translate-y-1/2 -ml-[6px] w-3 h-3 rotate-45 border border-amber-900 cursor-default ${keyHere === k ? 'bg-amber-300 ring-2 ring-amber-300/40' : 'bg-amber-400/80 hover:bg-amber-300'}`}
                    style={{ left: share(k.t) }}
                  />
                ))}
                <span className="absolute top-0 bottom-0 w-px bg-red-500 pointer-events-none" style={{ left: share(playhead) }} />
              </div>
            </div>
            <div className="flex items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => onChange(setKeyAt(frame, playhead, centre))}
                className="h-7 px-2.5 rounded-lg bg-violet-500 hover:bg-violet-400 text-white flex items-center gap-1 whitespace-nowrap shrink-0 cursor-default"
              >
                <Plus className="w-3 h-3" /> Keyframe at <span className="font-mono">{clock(playhead)}</span>
              </button>
              <span className="flex-1 text-slate-500 truncate">{keyHere ? 'This keyframe is picked' : frame.keys.length > 0 ? 'Click a diamond to go to it' : 'Add two to make it move'}</span>
              <button
                type="button"
                disabled={!keyHere}
                onClick={() => keyHere && onChange({ ...frame, keys: frame.keys.filter((x) => x !== keyHere), ...(frame.keys.length === 1 ? { x: keyHere.x, y: keyHere.y } : {}) })}
                aria-label="Remove the keyframe at the playhead"
                title="Remove the keyframe at the playhead"
                className="w-7 h-7 rounded-md flex items-center justify-center text-slate-500 hover:text-rose-300 hover:bg-slate-800 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-500 cursor-default"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
            {follow && <ReframeRow reframer={follow} />}
          </div>
        </>
      )}
      <p className="px-4 py-3 text-[10.5px] text-slate-500">Only the MP4 is cut · DaVinci gets the whole picture</p>
    </div>
  );
};

/** V1's glitch cut in the preview: the picture's red and blue moved apart sideways (their shift set each frame). */
const GlitchV1Filter: React.FC = () => {
  const only = (c: 0 | 1 | 2) => [0, 1, 2].map((r) => [0, 1, 2, 3].map((k) => (r === c && k === c ? 1 : 0)).concat(0).join(' ')).join('  ') + '  0 0 0 1 0';
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute', width: 0, height: 0 }}>
      <filter id={GLITCH_V1} colorInterpolationFilters="sRGB" x="-3%" y="0" width="106%" height="100%">
        <feColorMatrix in="SourceGraphic" type="matrix" values={only(0)} result="r" />
        <feOffset in="r" dx="0" data-fx="red" result="ro" />
        <feColorMatrix in="SourceGraphic" type="matrix" values={only(1)} result="g" />
        <feColorMatrix in="SourceGraphic" type="matrix" values={only(2)} result="b" />
        <feOffset in="b" dx="0" data-fx="blue" result="bo" />
        <feBlend in="ro" in2="g" mode="screen" result="rg" />
        <feBlend in="rg" in2="bo" mode="screen" />
      </filter>
    </svg>
  );
};

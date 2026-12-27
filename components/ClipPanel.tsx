import { DEFAULT_MASK, type ClipMask } from '../services/clipMask';
import React from 'react';
import { Blend, Video, Crop, Droplets, Gauge, Layers, Move, Palette, Snowflake, SunDim } from 'lucide-react';
import { Select } from './Select';
import { hexColor, imageSize, solidFile } from '../services/stillFiles';
import { InspectorCard, InspectorRange, InspectorRow, InspectorToggle } from './InspectorCard';
import { DynamicZoomRow } from './DynamicZoomRow';
import { KeyedRange, keyAllControl, keyControl } from './KeyedRange';
import { ClipFxCards, type CardFocus, SlowRow } from './ClipFxCards';
import type { TextTracker } from './AutoTools';
import {
  DISSOLVE_SECONDS,
  MAX_SPEED,
  MIN_SPEED,
  clipBefore,
  clipCrop,
  clipOpacity,
  clipTransform,
  insertSpeed,
  cleanKeys,
  hasKeys,
  keyBase,
  keyValue,
  transformAt,
  withKey,
  withoutParams,
  TRANSFORM_KEYS,
  CROP_KEYS,
  cropAt,
  BLEND_MODES,
  blurBox,
  clipBlend,
  type BlendMode,
  dynamicZoomKeys,
  type DynamicZoom,
  type ClipKeys,
  type KeyParam,
  insertTrack,
  videoInsertEnd,
  transitionKind,
  withTransition,
  type TransitionKind,
  type ClipCrop,
  type ClipTransform,
  type VideoInsert,
} from '../services/videoEdit';

/*
 * Video edit's Clip page: everything about the clip picked on V2 and up, as
 * Resolve's Inspector has it. Transform, crop and opacity draw in the preview
 * at once; speed, freeze, fades and the dissolve change it on the timeline too.
 */


const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4];

/** The transitions into a clip from the one before it. */
const TRANSITIONS: { kind: TransitionKind | null; label: string; hint: string }[] = [
  { kind: null, label: 'Cut', hint: 'A straight cut' },
  { kind: 'dissolve', label: 'Dissolve', hint: 'Cross dissolve: the clip before fades into this one (Ctrl + T)' },
  { kind: 'black', label: 'Black', hint: 'Dip to black: the clip before goes to black, this one comes up from it' },
  { kind: 'white', label: 'White', hint: 'Dip to white: the clip before goes to white, this one comes up from it' },
  { kind: 'wipeLeft', label: 'Wipe', hint: 'Wipe: this clip is uncovered from one edge, over the clip before' },
  { kind: 'slideLeft', label: 'Slide', hint: 'Slide: this clip slides in from one edge, over the clip before' },
  { kind: 'iris', label: 'Iris', hint: 'Iris: this clip opens in a circle from the middle' },
  { kind: 'whipLeft', label: 'Whip', hint: 'Whip pan: this clip flies in from one side, smeared like a fast camera pan' },
  { kind: 'zoomBlur', label: 'Zoom blur', hint: 'Zoom blur: this clip rushes in from big and soft to sharp' },
  { kind: 'lightLeak', label: 'Light leak', hint: 'Light leak: this clip fades up through a warm burst of light' },
];

/** Which button a transition lights: a wipe or a slide from any side lights its own. */
const transitionGroup = (kind: TransitionKind | null): TransitionKind | null =>
  kind && kind.startsWith('wipe') ? 'wipeLeft' : kind && kind.startsWith('slide') ? 'slideLeft' : kind && kind.startsWith('whip') ? 'whipLeft' : kind;
/** The four sides a wipe or slide comes from. */
const SIDES: { side: 'Left' | 'Right' | 'Up' | 'Down'; label: string }[] = [
  { side: 'Left', label: 'Left' },
  { side: 'Right', label: 'Right' },
  { side: 'Up', label: 'Top' },
  { side: 'Down', label: 'Bottom' },
];

export const ClipPanel: React.FC<{
  clip: VideoInsert | null;
  clips: VideoInsert[];
  limit: number;
  playhead: number;
  /** Saves the clip as changed (its length may change too, for speed). */
  onChange: (clip: VideoInsert) => void;
  /** Speed changes the clip's length: the lane works out how far it may go. */
  onSpeed: (speed: number) => void;
  onFreeze: () => void;
  /** Play backwards, on or off; `busy` while it (or another file) is being made. */
  onReverse?: () => void;
  busy?: boolean;
  onSeek: (t: number) => void;
  /** Transform, crop, opacity and speed ('video'), its effects ('effects'), or fades and the transition ('transition'). */
  part: 'video' | 'effects' | 'transition';
  /** A card the Library's effects opened. */
  focus?: CardFocus;
  /** The frame's width ÷ height (for split screen), and the main video with its tracker (for Follow a thing). */
  frameAspect?: number;
  tracker?: TextTracker;
  videoUrl?: string | null;
}> = ({ clip, clips, limit, playhead, onChange, onSpeed, onFreeze, onReverse, busy = false, onSeek, part, focus, frameAspect = 16 / 9, tracker, videoUrl }) => {
  const lit = (card: string) => (focus?.card === card ? focus.n : 0);
  if (!clip) {
    return (
      <div className="flex-1 grid place-items-center text-center px-6">
        <div className="flex flex-col items-center gap-2">
          <Move className="w-6 h-6 text-slate-600" />
          <p className="text-[12.5px] text-slate-300">Pick a clip on V2 or above</p>
          <p className="text-[11.5px] text-slate-500">Its size, place, crop, see-through, speed, fades and dissolve show here.</p>
        </div>
      </div>
    );
  }
  const t = clipTransform(clip);
  const c = clipCrop(clip);
  const opacity = clipOpacity(clip);
  const speed = insertSpeed(clip);
  const end = videoInsertEnd(clip, limit);
  const length = end - clip.start;
  const before = clipBefore(clip, clips, limit);
  const setT = (patch: Partial<ClipTransform>) => {
    const next = { ...t, ...patch };
    const plain = next.zoom === 1 && next.x === 0 && next.y === 0 && next.rotation === 0 && !next.tiltX && !next.tiltY;
    onChange({ ...clip, transform: plain ? undefined : next });
  };
  const setC = (patch: Partial<ClipCrop>) => {
    const next = { ...c, ...patch };
    onChange({ ...clip, crop: next.left || next.right || next.top || next.bottom ? next : undefined });
  };
  const under = playhead >= clip.start && playhead < end;
  // Keyframes: their clock starts where the clip's file would; what each setting is at the playhead.
  const keys = cleanKeys(clip.keys);
  const base = keyBase(clip);
  const kt = playhead - base;
  const now = transformAt(t, keys, kt);
  const opacityNow = Math.min(1, Math.max(0, keyValue(keys?.opacity, kt, opacity)));
  const cropNow = cropAt(c, keys, kt);
  const keyedT = hasKeys(keys, TRANSFORM_KEYS);
  const keyedC = hasKeys(keys, CROP_KEYS);
  const CROP_SIDE: Partial<Record<KeyParam, keyof ClipCrop>> = { cropLeft: 'left', cropRight: 'right', cropTop: 'top', cropBottom: 'bottom' };
  /** Saves new keyframes; `plain` are the values settings keep when their last keyframe goes. */
  const applyKeys = (next: ClipKeys | null, plain: Partial<Record<KeyParam, number>> = {}) => {
    let out: VideoInsert = { ...clip, keys: next ?? undefined };
    for (const [param, v] of Object.entries(plain) as [KeyParam, number][]) {
      if (param === 'opacity') out = { ...out, opacity: v >= 0.999 ? undefined : v };
      else if (CROP_SIDE[param]) {
        const cut = { ...clipCrop(out), [CROP_SIDE[param] as keyof ClipCrop]: v };
        out = { ...out, crop: cut.left || cut.right || cut.top || cut.bottom ? cut : undefined };
      } else {
        const moved = { ...clipTransform(out), [param]: v };
        out = { ...out, transform: moved.zoom === 1 && moved.x === 0 && moved.y === 0 && moved.rotation === 0 && !moved.tiltX && !moved.tiltY ? undefined : moved };
      }
    }
    onChange(out);
  };
  const offClip = under ? null : 'Put the playhead over this clip to set a keyframe';
  const keyed = (param: KeyParam, current: number) => ({
    ...keyControl(keys, param, kt, current, (next, plain) => applyKeys(next, plain === undefined ? {} : { [param]: plain }), (at) => onSeek(base + at), offClip),
    onClear: () => applyKeys(withoutParams(keys, [param]) ?? null, { [param]: param === 'zoom' || param === 'opacity' ? 1 : 0 }),
  });
  /** A section's own diamond: all of its settings at once. */
  const keyedAll = (settings: [KeyParam, number][]) => keyAllControl(keys, settings, kt, applyKeys, (at) => onSeek(base + at), offClip);
  /** A slider moved: the keyframe at the playhead (a new one there) once the setting has any, else its one value. */
  const set = (param: KeyParam, v: number) => {
    if (keys?.[param]?.length) {
      if (under) onChange({ ...clip, keys: withKey(keys, param, kt, v) });
    } else if (param === 'opacity') onChange({ ...clip, opacity: v >= 0.999 ? undefined : v });
    else if (CROP_SIDE[param]) setC({ [CROP_SIDE[param] as keyof ClipCrop]: v });
    else setT({ [param]: v });
  };
  /** A dynamic zoom over the whole clip, from its size and place at its start. */
  const dynamicZoom = (kind: DynamicZoom) => {
    const from = clip.start - base;
    onChange({ ...clip, keys: dynamicZoomKeys(keys, transformAt(t, keys, from), from, end - base, kind) ?? undefined });
  };
  const fadeMax = Math.max(0.1, Math.min(10, length));
  return (
    <div className="flex flex-col gap-3">
      {part === 'video' && clip.still === 'blur' && (
        <InspectorCard icon={Droplets} title="Blur box" focusKey={lit('Blur box')} value={`${Math.round(blurBox(clip).w * 100)} × ${Math.round(blurBox(clip).h * 100)} %`} foldable={false}>
          <KeyedRange label="Position X" value={now.x} min={-0.5} max={0.5} step={0.005} shown={`${Math.round(now.x * 100)} %`} onChange={(v) => set('x', v)} keyed={keyed('x', now.x)} box={{ scale: 100, unit: ' %', digits: 1 }} />
          <KeyedRange label="Position Y" value={now.y} min={-0.5} max={0.5} step={0.005} shown={`${Math.round(now.y * 100)} %`} onChange={(v) => set('y', v)} keyed={keyed('y', now.y)} box={{ scale: 100, unit: ' %', digits: 1 }} />
          <InspectorRange label="Width" value={blurBox(clip).w} min={0.02} max={1} step={0.005} shown={`${Math.round(blurBox(clip).w * 100)} %`} onChange={(w) => onChange({ ...clip, box: { ...blurBox(clip), w } })} />
          <InspectorRange label="Height" value={blurBox(clip).h} min={0.02} max={1} step={0.005} shown={`${Math.round(blurBox(clip).h * 100)} %`} onChange={(h) => onChange({ ...clip, box: { ...blurBox(clip), h } })} />
          <InspectorRange label="Strength" value={clip.blur ?? 0.5} min={0} max={1} step={0.01} shown={`${Math.round((clip.blur ?? 0.5) * 100)} %`} onChange={(blur) => onChange({ ...clip, blur })} def={0.5} />
          <p className="text-[11px] text-slate-500">
            Blurs everything under it on the tracks below, V1 included. Key its place (the diamonds) to follow a face. The MP4 has it; a DaVinci timeline leaves it out (blur it there with Resolve's own tools).
          </p>
        </InspectorCard>
      )}
      {part === 'video' && clip.still === 'solid' && (
        <InspectorCard icon={Palette} title="Colour" value={clip.color ?? '#101014'} foldable={false}>
          <label className="flex items-center gap-2 text-[12px] text-slate-400">
            <span className="w-[76px] shrink-0">Colour</span>
            <input
              type="color"
              value={hexColor(clip.color) ?? '#101014'}
              onChange={async (e) => {
                const color = hexColor(e.currentTarget.value) ?? '#101014';
                const size = await imageSize(clip.file);
                const file = await solidFile(color, size ? size.width / size.height : 16 / 9);
                onChange({ ...clip, color, file });
              }}
              className="w-10 h-7 rounded border border-[#2a2c32] bg-transparent cursor-default"
              aria-label="Solid colour"
            />
            <span className="font-mono text-slate-200">{clip.color ?? '#101014'}</span>
          </label>
        </InspectorCard>
      )}
      {part === 'video' && clip.still !== 'blur' && (
      <>
      <InspectorCard
        icon={Move}
        title="Transform"
        value={keyedT ? 'Keyframed' : t.zoom !== 1 || t.x || t.y || t.rotation ? `${Math.round(t.zoom * 100)} %` : 'Fit'}
        onReset={() => onChange({ ...clip, transform: undefined, keys: withoutParams(keys, TRANSFORM_KEYS) })}
        resetDisabled={!clip.transform && !keyedT}
        resetTip="Fit the frame again, in the middle, not turned, with no keyframes"
        keyed={keyedAll([['zoom', now.zoom], ['x', now.x], ['y', now.y], ['rotation', now.rotation], ['tiltX', now.tiltX ?? 0], ['tiltY', now.tiltY ?? 0]])}
      >
        <KeyedRange label="Zoom" value={now.zoom} min={0.05} max={4} step={0.01} shown={`${Math.round(now.zoom * 100)} %`} onChange={(v) => set('zoom', v)} keyed={keyed('zoom', now.zoom)} def={1} box={{ scale: 100, unit: ' %', digits: 1 }} />
        <KeyedRange label="Position X" value={now.x} min={-1} max={1} step={0.005} shown={`${Math.round(now.x * 100)} %`} onChange={(v) => set('x', v)} keyed={keyed('x', now.x)} def={0} box={{ scale: 100, unit: ' %', digits: 1 }} />
        <KeyedRange label="Position Y" value={now.y} min={-1} max={1} step={0.005} shown={`${Math.round(now.y * 100)} %`} onChange={(v) => set('y', v)} keyed={keyed('y', now.y)} def={0} box={{ scale: 100, unit: ' %', digits: 1 }} />
        <KeyedRange label="Rotation" value={now.rotation} min={-180} max={180} step={0.5} shown={`${now.rotation.toFixed(1)}°`} onChange={(v) => set('rotation', v)} keyed={keyed('rotation', now.rotation)} def={0} box={{ scale: 1, unit: '°', digits: 1 }} />
        {/* 3D: turned in depth, as the MP4 draws it by its corners. */}
        <KeyedRange label="Tilt (3D)" value={now.tiltX ?? 0} min={-80} max={80} step={0.5} shown={`${(now.tiltX ?? 0).toFixed(1)}°`} onChange={(v) => set('tiltX', v)} keyed={keyed('tiltX', now.tiltX ?? 0)} def={0} box={{ scale: 1, unit: '°', digits: 1 }} />
        <KeyedRange label="Turn (3D)" value={now.tiltY ?? 0} min={-80} max={80} step={0.5} shown={`${(now.tiltY ?? 0).toFixed(1)}°`} onChange={(v) => set('tiltY', v)} keyed={keyed('tiltY', now.tiltY ?? 0)} def={0} box={{ scale: 1, unit: '°', digits: 1 }} />
        <DynamicZoomRow onPick={dynamicZoom} what="the clip" />
      </InspectorCard>

      <InspectorCard
        icon={Crop}
        title="Crop"
        value={keyedC ? 'Keyframed' : c.left || c.right || c.top || c.bottom ? 'Cropped' : 'None'}
        open={Boolean(clip.crop) || keyedC}
        onReset={() => onChange({ ...clip, crop: undefined, keys: withoutParams(keys, CROP_KEYS) ?? undefined })}
        resetDisabled={!clip.crop && !keyedC}
        resetTip="Keep the whole picture, with no keyframes"
        keyed={keyedAll([['cropLeft', cropNow.left], ['cropRight', cropNow.right], ['cropTop', cropNow.top], ['cropBottom', cropNow.bottom]])}
      >
        <KeyedRange label="Left" value={cropNow.left} min={0} max={0.45} step={0.005} shown={`${Math.round(cropNow.left * 100)} %`} onChange={(v) => set('cropLeft', v)} keyed={keyed('cropLeft', cropNow.left)} def={0} box={{ scale: 100, unit: ' %', digits: 1 }} />
        <KeyedRange label="Right" value={cropNow.right} min={0} max={0.45} step={0.005} shown={`${Math.round(cropNow.right * 100)} %`} onChange={(v) => set('cropRight', v)} keyed={keyed('cropRight', cropNow.right)} def={0} box={{ scale: 100, unit: ' %', digits: 1 }} />
        <KeyedRange label="Top" value={cropNow.top} min={0} max={0.45} step={0.005} shown={`${Math.round(cropNow.top * 100)} %`} onChange={(v) => set('cropTop', v)} keyed={keyed('cropTop', cropNow.top)} def={0} box={{ scale: 100, unit: ' %', digits: 1 }} />
        <KeyedRange label="Bottom" value={cropNow.bottom} min={0} max={0.45} step={0.005} shown={`${Math.round(cropNow.bottom * 100)} %`} onChange={(v) => set('cropBottom', v)} keyed={keyed('cropBottom', cropNow.bottom)} def={0} box={{ scale: 100, unit: ' %', digits: 1 }} />
      </InspectorCard>

      <InspectorCard
        icon={SunDim}
        title="Opacity"
        value={keys?.opacity ? 'Keyframed' : `${Math.round(opacity * 100)} %`}
        onReset={() => onChange({ ...clip, opacity: undefined, keys: withoutParams(keys, ['opacity']) })}
        resetDisabled={opacity >= 0.999 && !keys?.opacity}
        resetTip="Fully seen again, with no keyframes"
        keyed={keyedAll([['opacity', opacityNow]])}
      >
        <KeyedRange label="Opacity" value={opacityNow} min={0} max={1} step={0.01} shown={`${Math.round(opacityNow * 100)} %`} onChange={(v) => set('opacity', v)} keyed={keyed('opacity', opacityNow)} def={1} box={{ scale: 100, unit: ' %', digits: 1 }} />
      </InspectorCard>

      <InspectorCard
        icon={Layers}
        title="Composite"
        value={clipBlend(clip) === 'normal' ? (clip.ownColor ? 'Own colour' : 'Normal') : clipBlend(clip)}
        open={clipBlend(clip) !== 'normal' || Boolean(clip.ownColor)}
        onReset={() => onChange({ ...clip, blend: undefined, ownColor: undefined })}
        resetDisabled={clipBlend(clip) === 'normal' && !clip.ownColor}
        resetTip="Normal again"
      >
        <InspectorRow label="Keep its own colour">
          <span title="The video's picture colour (Mono, Warm…) leaves this clip as it is, as for a logo. It is then drawn over the coloured picture">
            <InspectorToggle label="Keep its own colour" on={Boolean(clip.ownColor)} onChange={(on) => onChange({ ...clip, ownColor: on || undefined })} />
          </span>
        </InspectorRow>
        <div className="flex items-center gap-1.5 text-[12px]">
          <span className="w-[76px] shrink-0 text-slate-400" title="How its picture mixes with what is under it (Resolve's Composite Mode)">Blend</span>
          <Select
            value={clipBlend(clip)}
            onChange={(v) => onChange({ ...clip, blend: v === 'normal' ? undefined : (v as BlendMode) })}
            ariaLabel="Blend mode"
            size="sm"
            className="flex-1 min-w-0"
            options={BLEND_MODES.map((m) => ({
              value: m,
              label: m === 'normal' ? 'Normal' : m === 'add' ? 'Add' : m.charAt(0).toUpperCase() + m.slice(1),
              hint:
                m === 'screen'
                  ? 'Lightens: black drops out (light leaks, glows)'
                  : m === 'multiply'
                    ? 'Darkens: white drops out (a logo on white)'
                    : m === 'overlay'
                      ? 'More contrast: lights and darks both'
                      : m === 'add'
                        ? 'Adds the light: brighter than Screen'
                        : 'Covers what is under it',
            }))}
          />
        </div>
        <p className="text-[11px] text-slate-500">The preview and the MP4 mix it the same way. A DaVinci timeline keeps the blend.</p>
      </InspectorCard>

      {(() => {
        const m = clip.mask ?? null;
        const setMask = (patch: Partial<ClipMask> | null) => onChange({ ...clip, mask: patch === null ? undefined : { ...(m ?? DEFAULT_MASK), ...patch } });
        return (
          <InspectorCard
            icon={Layers}
            title="Mask"
            focusKey={lit('Mask')}
            value={m ? `${m.shape === 'ellipse' ? 'Ellipse' : 'Rectangle'}${m.invert ? ' · inverted' : ''}` : 'none'}
            open={Boolean(m)}
            onReset={() => setMask(null)}
            resetDisabled={!m}
            resetTip="No mask: all of it shows"
          >
            <div className="flex items-center gap-1 text-[12px]" role="group" aria-label="Mask shape">
              <span className="w-[76px] shrink-0 text-slate-400">Shape</span>
              {(['none', 'ellipse', 'rect'] as const).map((sh) => (
                <button
                  key={sh}
                  type="button"
                  aria-pressed={(m?.shape ?? 'none') === sh}
                  onClick={() => setMask(sh === 'none' ? null : { shape: sh })}
                  className={`flex-1 h-7 rounded-md text-[11px] cursor-default ${(m?.shape ?? 'none') === sh ? 'bg-violet-500/30 text-white ring-1 ring-violet-300/70' : 'bg-white/5 text-slate-300 hover:bg-white/10'}`}
                >
                  {sh === 'none' ? 'None' : sh === 'ellipse' ? 'Ellipse' : 'Rectangle'}
                </button>
              ))}
            </div>
            {m && (
              <>
                <InspectorRange label="Across" value={m.x} min={0} max={1} step={0.01} shown={`${Math.round(m.x * 100)} %`} onChange={(x) => setMask({ x })} />
                <InspectorRange label="Down" value={m.y} min={0} max={1} step={0.01} shown={`${Math.round(m.y * 100)} %`} onChange={(y) => setMask({ y })} />
                <InspectorRange label="Width" value={m.w} min={0.05} max={1.5} step={0.01} shown={`${Math.round(m.w * 100)} %`} onChange={(w) => setMask({ w })} />
                <InspectorRange label="Height" value={m.h} min={0.05} max={1.5} step={0.01} shown={`${Math.round(m.h * 100)} %`} onChange={(h) => setMask({ h })} />
                <InspectorRange label="Soft edge" value={m.feather} min={0} max={0.5} step={0.01} shown={`${Math.round(m.feather * 200)} %`} onChange={(feather) => setMask({ feather })} />
                <label className="flex items-center gap-1.5 text-[12px]">
                  <span className="w-[76px] shrink-0 text-slate-400">Invert</span>
                  <input type="checkbox" checked={Boolean(m.invert)} onChange={(e) => setMask({ invert: e.currentTarget.checked || undefined })} className="accent-violet-500" />
                  <span className="text-[11px] text-slate-500">{m.invert ? 'All but the shape shows' : 'Only the shape shows'}</span>
                </label>
              </>
            )}
            <p className="text-[11px] text-slate-500">In shares of the clip's own picture. The preview and the MP4 cut the same shape.</p>
          </InspectorCard>
        );
      })()}

      {!clip.still && (
      <InspectorCard
        icon={Gauge}
        title="Speed"
        value={clip.freeze ? 'Freeze' : `${Math.round(speed * 100)} %`}
        onReset={clip.freeze ? undefined : () => onSpeed(1)}
        resetDisabled={Math.abs(speed - 1) < 0.001}
        resetTip="100 % again (Ctrl + R)"
      >
        {clip.freeze ? (
          <p className="text-[11.5px] text-slate-400">A freeze frame holds one picture: drag its edge on the timeline to make it longer or shorter. It has no sound.</p>
        ) : (
          <>
            <div className="grid grid-cols-6 gap-1" role="group" aria-label="Speed">
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={Math.abs(speed - s) < 0.001}
                  onClick={() => onSpeed(s)}
                  className={`h-7 rounded-md text-[11px] tabular-nums cursor-default ${Math.abs(speed - s) < 0.001 ? 'bg-violet-500/25 text-violet-100 ring-1 ring-violet-400' : 'bg-[#0b0c0e] border border-[#2a2c32] text-slate-300 hover:text-white'}`}
                >
                  {Math.round(s * 100)}%
                </button>
              ))}
            </div>
            <InspectorRange label="Speed" value={speed} min={MIN_SPEED} max={MAX_SPEED} step={0.05} shown={`${Math.round(speed * 100)} %`} onChange={onSpeed} def={1} />
            {onReverse && (
              <InspectorRow label="Play backwards">
                <InspectorToggle label="Play backwards" on={Boolean(clip.reversed)} onChange={onReverse} disabled={busy} />
              </InspectorRow>
            )}
            {(speed < 0.95 || clip.ramp?.some((p) => p.v < 0.95)) && <SlowRow value={clip.slow} onChange={(slow) => onChange({ ...clip, slow })} />}
            <p className="text-[11px] text-slate-500">The clip gets shorter or longer with it, and so does its sound. Ctrl + R picks 100 % again.</p>
          </>
        )}
        <button
          type="button"
          onClick={onFreeze}
          disabled={clip.freeze || !under}
          title={under ? 'Hold the frame at the playhead for 2 s; the rest of the clip moves later (Shift + R)' : 'Put the playhead on this clip first'}
          className="h-8 px-2.5 rounded-lg border border-[#2a2c32] text-[12px] text-sky-200 hover:bg-sky-500/10 disabled:opacity-40 disabled:hover:bg-transparent flex items-center gap-1.5 self-start cursor-default"
        >
          <Snowflake className="w-3.5 h-3.5" /> Freeze frame at the playhead
          <kbd className="ml-1 text-[10px] text-slate-500 font-mono">Shift R</kbd>
        </button>
      </InspectorCard>
      )}

      {!clip.still && (
        <InspectorCard icon={Video} title="Stabilise" focusKey={lit('Stabilise')} value={clip.stabilise ? 'in the MP4' : 'off'} on={Boolean(clip.stabilise)} onToggle={(on) => onChange({ ...clip, stabilise: on || undefined })}>
          <p className="text-[11px] text-slate-500">Steadies a shaky hand-held shot in the MP4 (two passes; it crops in a little). The preview shows it as it is. In a DaVinci timeline, use Resolve's own Stabilizer.</p>
        </InspectorCard>
      )}

      <ClipFxCards part="video" clip={clip} limit={limit} playhead={playhead} frameAspect={frameAspect} onChange={onChange} focus={focus} />

      </>
      )}
      {part === 'effects' &&
        (clip.still === 'blur' ? (
          <p className="text-[11.5px] text-slate-500">A blur box has no effects of its own: its size and strength are in Video.</p>
        ) : (
          <ClipFxCards part="effects" onSeek={onSeek} clip={clip} limit={limit} playhead={playhead} frameAspect={frameAspect} onChange={onChange} tracker={tracker} videoUrl={videoUrl} focus={focus} />
        ))}
      {part === 'transition' && (
      <InspectorCard
        icon={Blend}
        title="Fade and dissolve"
        value={clip.fadeIn || clip.fadeOut || clip.dissolve ? 'On' : 'None'}
        onReset={() => onChange(withTransition({ ...clip, fadeIn: undefined, fadeOut: undefined }, null))}
        resetDisabled={!clip.fadeIn && !clip.fadeOut && !transitionKind(clip)}
        resetTip="No fades, and a straight cut from the clip before"
      >
        <InspectorRange label="Fade in" value={clip.fadeIn ?? 0} min={0} max={fadeMax} step={0.05} shown={`${(clip.fadeIn ?? 0).toFixed(2)} s`} onChange={(v) => onChange({ ...clip, fadeIn: v > 0 ? v : undefined })} def={0} />
        <InspectorRange label="Fade out" value={clip.fadeOut ?? 0} min={0} max={fadeMax} step={0.05} shown={`${(clip.fadeOut ?? 0).toFixed(2)} s`} onChange={(v) => onChange({ ...clip, fadeOut: v > 0 ? v : undefined })} def={0} />
        {before ? (
          <>
            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] text-slate-400 truncate" title={before.file.name}>
                Transition from {before.file.name}
              </span>
              <div role="radiogroup" aria-label="Transition" className="grid grid-cols-4 gap-1">
                {TRANSITIONS.map((t) => (
                  <button
                    key={t.label}
                    type="button"
                    role="radio"
                    aria-checked={transitionGroup(transitionKind(clip)) === t.kind}
                    onClick={() => onChange(withTransition(clip, t.kind))}
                    title={t.hint}
                    className={`h-7 rounded-md text-[11px] cursor-default ${transitionGroup(transitionKind(clip)) === t.kind ? 'bg-violet-500/30 text-white ring-1 ring-violet-300/70' : 'bg-white/5 text-slate-300 hover:bg-white/10'}`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
            {(() => {
              const kind = transitionKind(clip);
              const group = kind?.startsWith('wipe') ? 'wipe' : kind?.startsWith('slide') ? 'slide' : kind?.startsWith('whip') ? 'whip' : null;
              if (!group) return null;
              return (
                <div role="radiogroup" aria-label={group === 'wipe' ? 'Wipe from' : group === 'whip' ? 'Whip from' : 'Slide from'} className="flex items-center gap-1">
                  <span className="w-[84px] shrink-0 text-[12px] text-slate-400">From</span>
                  {SIDES.filter(({ side }) => group !== 'whip' || side === 'Left' || side === 'Right').map(({ side, label }) => {
                    const id = `${group}${side}` as TransitionKind;
                    return (
                      <button
                        key={side}
                        type="button"
                        role="radio"
                        aria-checked={kind === id}
                        onClick={() => onChange(withTransition(clip, id))}
                        className={`flex-1 h-7 rounded-md text-[11px] cursor-default ${kind === id ? 'bg-violet-500/30 text-white ring-1 ring-violet-300/70' : 'bg-white/5 text-slate-300 hover:bg-white/10'}`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              );
            })()}
            {transitionKind(clip) && (
              <InspectorRange
                label="Transition length"
                value={clip.dissolve ?? 0}
                min={0.1}
                max={Math.max(0.2, Math.min(4, length))}
                step={0.05}
                shown={`${(clip.dissolve ?? 0).toFixed(2)} s`}
                onChange={(v) => onChange({ ...clip, dissolve: v })}
              />
            )}
          </>
        ) : (
          <p className="text-[11px] text-slate-500">
            A transition needs a clip right before this one on V{insertTrack(clip)}, touching it. Ctrl + T at a cut adds a cross dissolve of {DISSOLVE_SECONDS} s; Effects › Transitions adds the others.
          </p>
        )}
        <p className="text-[11px] text-slate-500">Or drag the white handles on the clip's top corners.</p>
      </InspectorCard>
      )}
    </div>
  );
};

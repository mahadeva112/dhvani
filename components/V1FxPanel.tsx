import React, { useRef, useState } from 'react';
import { Vibrate, Video } from 'lucide-react';
import { SHAKE_KINDS, shakeKeys } from '../server/lib/clipFx.js';
import { VideoEffectsCard } from './VideoEffectsCard';
import { MaskCard, type MaskDesk } from './MaskCard';
import { cleanV1Fx, effectStretch, maskStretch, setV1Fx, v1FxOn, type V1Backdrop, type V1Fx, type V1FxSettings, type V1Span } from '../services/v1Fx';
import { cleanKeys, transformAt, type ClipKeys, type ClipTransform } from '../services/videoEdit';
import { ChromaCard, GlitchCard, MotionBlurCard, RampCard, type CardFocus } from './ClipFxCards';
import { InspectorCard, InspectorRange } from './InspectorCard';
import { Select } from './Select';

/*
 * V1's effects in the Inspector (Mock A, 2026-12-22): the same cards as a
 * clip's, on one V1 piece or on the whole video. Speed ramp and Stabilise sit
 * with the picture's size ('video'); the rest are the Effects tab.
 */

export type V1Scope = 'piece' | 'whole';

/** A picture for behind a green screen, small enough to keep in the project: a JPEG of 1920 across at most. */
const asBackdrop = async (file: File): Promise<string> => {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.round(bitmap.width * scale));
  canvas.height = Math.max(2, Math.round(bitmap.height * scale));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.88);
};

const Behind: React.FC<{ bg?: V1Backdrop; onChange: (bg: V1Backdrop | undefined) => void; tip?: string }> = ({ bg, onChange, tip = 'What shows where the colour went' }) => {
  const file = useRef<HTMLInputElement>(null);
  const [failed, setFailed] = useState(false);
  return (
    <>
      <div className="flex items-center gap-1.5 text-[12px]">
        <span className="w-[76px] shrink-0 text-slate-400" title={tip}>Behind it</span>
        <input type="color" value={bg?.color ?? '#000000'} onChange={(e) => onChange({ color: e.currentTarget.value })} title="A colour behind it" aria-label="Colour behind it" className="w-7 h-6 rounded border border-edge bg-transparent cursor-default" />
        <button type="button" onClick={() => file.current?.click()} className="h-7 px-2 rounded-md border border-edge text-[11px] text-slate-200 hover:bg-white/5 cursor-default">
          {bg?.image ? 'Another picture…' : 'Picture…'}
        </button>
        {bg?.image && <img src={bg.image} alt="The picture behind it" className="h-7 w-12 object-cover rounded" />}
        <input
          ref={file}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const picked = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (!picked) return;
            setFailed(false);
            asBackdrop(picked).then((image) => onChange({ image }), () => setFailed(true));
          }}
        />
      </div>
      {failed && <p role="alert" className="text-[11px] text-amber-300">That picture could not be read. Try a JPEG or PNG.</p>}
    </>
  );
};

/** 62.5 as "1:02.5". */
const stamp = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

export const V1FxPanel: React.FC<{
  part: 'video' | 'effects';
  transform: ClipTransform;
  keys: ClipKeys | null;
  onChange: (transform: ClipTransform, keys: ClipKeys | null) => void;
  /** The V1 piece picked, or under the playhead; null off the video. */
  piece: V1Span | null;
  /** The whole video, on the timeline. */
  length: number;
  scope: V1Scope;
  onScope: (scope: V1Scope) => void;
  playhead: number;
  /** The video's own width over its height. */
  aspect?: number;
  onSeek?: (time: number) => void;
  focus?: CardFocus;
  /** Its masks, changed on the picture too. */
  masks?: MaskDesk;
}> = ({ part, transform, keys, onChange, piece, length, scope, onScope, playhead, aspect = 16 / 9, onSeek, focus, masks: desk }) => {
  const [shake, setShake] = useState(SHAKE_KINDS[0].id);
  const [strength, setStrength] = useState(1);
  const whole = { start: 0, end: length };
  const cut = Boolean(piece && (piece.start > 0.01 || piece.end < length - 0.01));
  const span = cut && scope === 'piece' ? piece! : whole;
  const now = v1FxOn(transform.fx, span);
  /** Where Motion's effects go: a stretch of their own when the playhead is on one. */
  const on = effectStretch(transform.fx, span, playhead);
  const cutOut = maskStretch(transform.fx, span, playhead);
  const lit = (card: string) => (focus?.card === card ? focus.n : 0);
  const withFx = (fx: V1Fx[]): ClipTransform => {
    const { fx: _was, ...rest } = transform;
    return fx.length ? { ...rest, fx } : rest;
  };
  const set = (patch: Partial<V1FxSettings>) => onChange(withFx(setV1Fx(cleanV1Fx(transform.fx), span, patch)), keys);
  /** Camera shake as Position and Rotation keyframes, zoomed in a touch so no edge shows. */
  const addShake = (t0: number, t1: number) => {
    const at = transformAt(transform, keys, t0);
    const k = shakeKeys(shake, t0, t1, strength, Math.round(t0 * 1000) % 9973, { x: at.x, y: at.y, rotation: at.rotation }) as Record<'x' | 'y' | 'rotation', { t: number; v: number; e?: 'inOut' }[]>;
    const next: ClipKeys = { ...(keys ?? {}) };
    for (const p of ['x', 'y', 'rotation'] as const) next[p] = [...(next[p] ?? []).filter((q) => q.t < t0 - 0.01 || q.t > t1 + 0.01), ...k[p]].sort((a, b) => a.t - b.t).slice(0, 200);
    onChange({ ...transform, zoom: Math.max(transform.zoom, 1.06) }, cleanKeys(next));
  };
  const button = 'h-7 px-2.5 rounded-md border border-edge text-[11px] text-slate-200 hover:bg-white/5 disabled:opacity-40 cursor-default';
  return (
    <div className="flex flex-col gap-3">
      {cut && (
        <div role="group" aria-label="Where the effects go" className="flex rounded-md bg-[#0c0d0f] p-0.5">
          {([['piece', 'This V1 piece'], ['whole', 'Whole video']] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={scope === id} onClick={() => onScope(id)} className={`flex-1 h-6 rounded text-[11px] cursor-default ${scope === id ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}>
              {label}
            </button>
          ))}
        </div>
      )}
      {part === 'video' ? (
        <>
          {desk && (
            <MaskCard
              masks={cutOut.masks}
              onChange={(masks) => onChange(withFx(setV1Fx(cleanV1Fx(transform.fx), cutOut, { masks, masksFrom: masks && cutOut.from, ...(!masks && !now.chroma && { bg: undefined }) })), keys)}
              moves
              what="video"
              desk={desk}
              time={playhead - cutOut.start + cutOut.from}
              under={playhead >= cutOut.start && playhead < cutOut.end}
              onSeek={(t) => onSeek?.(cutOut.start + t - cutOut.from)}
              aspect={aspect}
              focusKey={lit('Mask')}
              where={cutOut.masks && (cutOut.start > span.start + 0.01 || cutOut.end < span.end - 0.01) ? `${stamp(cutOut.start)}–${stamp(cutOut.end)}` : undefined}
            >
              <Behind bg={cutOut.bg} onChange={(bg) => onChange(withFx(setV1Fx(cleanV1Fx(transform.fx), cutOut, { bg })), keys)} tip="What shows outside the masks: nothing is under V1, so it is black unless you pick" />
            </MaskCard>
          )}
          <RampCard
            key={`${span.start}-${span.end}`}
            ramp={now.ramp ?? null}
            length={span.end - span.start}
            into={playhead >= span.start && playhead < span.end ? playhead - span.start : null}
            onChange={(ramp) => set({ ramp })}
            slow={now.slow}
            onSlow={(slow) => set({ slow, ramp: now.ramp })}
            focusKey={lit('Speed ramp')}
            note="Its length stays, so the dub never moves: what goes slow here goes faster in the rest."
          />
          <InspectorCard icon={Video} title="Stabilise" focusKey={lit('Stabilise')} value={now.stabilise ? 'in the MP4' : 'off'} on={Boolean(now.stabilise)} onToggle={(on) => set({ stabilise: on || undefined })} foldable={false} />
        </>
      ) : (
        <>
          <VideoEffectsCard
            effects={on.effects}
            onChange={(effects) => onChange(withFx(setV1Fx(cleanV1Fx(transform.fx), on, { effects, effectsFrom: effects && on.from })), keys)}
            time={playhead >= on.start && playhead < on.end ? playhead - on.start + on.from : null}
            onSeek={onSeek && ((t) => onSeek(on.start + t - on.from))}
            where={on.start > span.start + 0.01 || on.end < span.end - 0.01 ? `${stamp(on.start)}–${stamp(on.end)}` : undefined}
            aspect={aspect}
            focusKey={lit('Motion effects')}
          />
          <ChromaCard chroma={now.chroma} onChange={(chroma) => set({ chroma, ...(!chroma && { bg: undefined }) })} focusKey={lit('Green screen')} tip="That colour goes see-through. There is nothing under V1, so pick what shows behind it.">
            <Behind bg={now.bg} onChange={(bg) => set({ bg })} />
          </ChromaCard>
          <GlitchCard glitch={now.glitch} onChange={(glitch) => set({ glitch })} focusKey={lit('Glitch')} />
          <MotionBlurCard amount={now.motionBlur} onChange={(motionBlur) => set({ motionBlur })} focusKey={lit('Motion blur')} tip="The MP4 blends neighbouring frames, so anything fast smears. The preview shows the video as it is." />
          <InspectorCard icon={Vibrate} title="Camera shake" focusKey={lit('Camera shake')} value={SHAKE_KINDS.find((k) => k.id === shake)?.label}>
            <Select size="sm" value={shake} onChange={setShake} options={SHAKE_KINDS.map((k) => ({ value: k.id, label: k.label, description: k.hint }))} ariaLabel="Kind of shake" />
            <InspectorRange label="Strength" value={strength} min={0.1} max={2} step={0.05} shown={`${Math.round(strength * 100)} %`} onChange={setStrength} def={1} />
            <div className="flex items-center gap-1.5" title="Made of Position and Rotation keyframes: the Transform diamonds show and change them">
              <button type="button" onClick={() => addShake(span.start, span.end)} className={button}>
                {cut && scope === 'piece' ? 'This piece' : 'Whole video'}
              </button>
              <button type="button" onClick={() => addShake(playhead, playhead + 0.6)} className={button}>
                At playhead
              </button>
            </div>
          </InspectorCard>
        </>
      )}
    </div>
  );
};

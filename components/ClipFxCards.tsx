import React, { useEffect, useState } from 'react';
import { Activity, Columns2, Gauge, Scan, Vibrate, Wind, Zap } from 'lucide-react';
import { InspectorCard, InspectorRange } from './InspectorCard';
import { Select } from './Select';
import { VideoEffectsCard } from './VideoEffectsCard';
import { cleanEffects } from '../services/videoEffects';
import type { TextTracker } from './AutoTools';
import { RAMP_PRESETS, SHAKE_KINDS, SPLIT_SLOTS, cleanRamp, rampSpeedAt, shakeKeys, splitPlace } from '../server/lib/clipFx.js';
import { isSlowMotion, type SlowMotion } from '../services/videoEdit';
import { cleanKeys, clipTransform, keyBase, transformAt, videoInsertEnd, type ClipKeys, type Keyframe, type VideoInsert } from '../services/videoEdit';

const KEY_COLOURS = [
  { color: '#00ff00', label: 'Green' },
  { color: '#0047bb', label: 'Blue' },
  { color: '#ffffff', label: 'White' },
  { color: '#000000', label: 'Black' },
];

/** A clip's picture size (width ÷ height), read from its file once. */
const useAspect = (clip: VideoInsert | null) => {
  const [aspect, setAspect] = useState<number | null>(null);
  useEffect(() => {
    if (!clip) return;
    let gone = false;
    const url = URL.createObjectURL(clip.file);
    const done = (w: number, h: number) => {
      if (!gone && w > 0 && h > 0) setAspect(w / h);
      URL.revokeObjectURL(url);
    };
    if (clip.still || /^image\//.test(clip.file.type)) {
      const img = new Image();
      img.onload = () => done(img.naturalWidth, img.naturalHeight);
      img.src = url;
    } else {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.onloadedmetadata = () => done(v.videoWidth, v.videoHeight);
      v.src = url;
    }
    return () => {
      gone = true;
    };
  }, [clip?.file]);
  return aspect;
};

/** Keys `add` laid over `keys` between `from` and `to` (its own keys there go). */
const mergeKeys = (keys: ClipKeys | null, add: Partial<Record<'x' | 'y' | 'rotation', Keyframe[]>>, from: number, to: number): ClipKeys => {
  const out: ClipKeys = { ...(keys ?? {}) };
  for (const [p, list] of Object.entries(add) as ['x' | 'y' | 'rotation', Keyframe[]][]) {
    const kept = (out[p] ?? []).filter((k) => k.t < from - 0.01 || k.t > to + 0.01);
    out[p] = [...kept, ...list].sort((a, b) => a.t - b.t).slice(0, 200);
  }
  return cleanKeys(out) ?? {};
};

/** The clip shaken from `from` to `to` (seconds on the timeline; its whole length when left out), as keyframes. */
export const shakeClip = (clip: VideoInsert, limit: number, kind: string, strength: number, from = clip.start, to = videoInsertEnd(clip, limit)): VideoInsert => {
  const keys = cleanKeys(clip.keys);
  const base = keyBase(clip);
  const t0 = from - base;
  const t1 = to - base;
  const t = clipTransform(clip);
  const at = transformAt(t, keys, t0);
  const k = shakeKeys(kind, t0, t1, strength, Math.round(clip.start * 1000) % 9973, { x: at.x, y: at.y, rotation: at.rotation });
  // A shaking picture shows its edges: a touch bigger keeps the frame filled.
  return { ...clip, keys: mergeKeys(keys, k as Partial<Record<'x' | 'y' | 'rotation', Keyframe[]>>, t0, t1), transform: { ...t, zoom: Math.max(t.zoom, 1.06) } };
};

type Chroma = NonNullable<VideoInsert['chroma']>;
type Glitch = NonNullable<VideoInsert['glitch']>;

/** Green screen: which colour goes, how much, and the glow it leaves; a clip's or V1's. `children` say what is behind it. */
export const ChromaCard: React.FC<{ chroma?: Chroma | null; onChange: (chroma: Chroma | undefined) => void; tip: string; focusKey?: number; children?: React.ReactNode }> = ({ chroma, onChange, tip, focusKey, children }) => (
  <InspectorCard
    icon={Scan}
    title="Green screen"
    focusKey={focusKey}
    value={chroma ? `${KEY_COLOURS.find((k) => k.color === chroma.color)?.label ?? chroma.color} out` : 'off'}
    open={Boolean(chroma)}
    on={Boolean(chroma)}
    onToggle={(on) => onChange(on ? { color: '#00ff00', strength: 0.5, spill: 0.5 } : undefined)}
  >
    {chroma && (
      <>
        <div className="flex items-center gap-1.5 text-[12px]" title={tip}>
          <span className="w-[76px] shrink-0 text-slate-400">Colour out</span>
          {KEY_COLOURS.map((k) => (
            <button
              key={k.color}
              type="button"
              title={k.label}
              aria-label={`${k.label} out`}
              aria-pressed={chroma.color === k.color}
              onClick={() => onChange({ ...chroma, color: k.color })}
              className={`w-6 h-6 rounded-full border-2 cursor-default ${chroma.color === k.color ? 'border-indigo-400' : 'border-transparent'}`}
              style={{ background: k.color }}
            />
          ))}
          <input type="color" value={chroma.color} onChange={(e) => onChange({ ...chroma, color: e.currentTarget.value.toLowerCase() })} aria-label="Any colour out" className="w-7 h-6 rounded border border-edge bg-transparent cursor-default" />
        </div>
        <InspectorRange label="Strength" value={chroma.strength} min={0} max={1} step={0.01} shown={`${Math.round(chroma.strength * 100)} %`} onChange={(strength) => onChange({ ...chroma, strength })} def={0.5} />
        <InspectorRange label="Spill" value={chroma.spill} min={0} max={1} step={0.01} shown={`${Math.round(chroma.spill * 100)} %`} onChange={(spill) => onChange({ ...chroma, spill })} def={0.5} />
        {children}
      </>
    )}
  </InspectorCard>
);

export const GlitchCard: React.FC<{ glitch?: Glitch | null; onChange: (glitch: Glitch | undefined) => void; focusKey?: number }> = ({ glitch, onChange, focusKey }) => (
  <InspectorCard
    icon={Zap}
    title="Glitch"
    focusKey={focusKey}
    value={glitch ? `about every ${glitch.every.toFixed(1)} s` : 'off'}
    open={Boolean(glitch)}
    on={Boolean(glitch)}
    onToggle={(on) => onChange(on ? { amount: 0.5, every: 1.2, seed: Math.round(Math.random() * 1e5) } : undefined)}
  >
    {glitch && (
      <>
        <InspectorRange label="Strength" value={glitch.amount} min={0.05} max={1} step={0.01} shown={`${Math.round(glitch.amount * 100)} %`} onChange={(amount) => onChange({ ...glitch, amount })} def={0.5} />
        <InspectorRange label="Every" value={glitch.every} min={0.2} max={6} step={0.1} shown={`${glitch.every.toFixed(1)} s`} onChange={(every) => onChange({ ...glitch, every })} def={1.2} />
        <button type="button" onClick={() => onChange({ ...glitch, seed: (glitch.seed + 1) % 1e6 })} className="self-start h-7 px-2.5 rounded-lg border border-edge text-[11.5px] text-slate-200 hover:bg-white/5 cursor-default">
          Other moments
        </button>
      </>
    )}
  </InspectorCard>
);

export const MotionBlurCard: React.FC<{ amount?: number; onChange: (amount: number | undefined) => void; tip: string; focusKey?: number }> = ({ amount, onChange, tip, focusKey }) => (
  <InspectorCard icon={Wind} title="Motion blur" focusKey={focusKey} value={amount ? `${Math.round(amount * 100)} %` : 'off'} open={Boolean(amount)} on={Boolean(amount)} onToggle={(on) => onChange(on ? 0.5 : undefined)}>
    {amount ? (
      <div title={tip}>
        <InspectorRange label="Amount" value={amount} min={0.05} max={1} step={0.01} shown={`${Math.round(amount * 100)} %`} onChange={onChange} def={0.5} />
      </div>
    ) : null}
  </InspectorCard>
);

/** How the MP4 fills slow motion: each frame held, neighbours blended, or new frames made between. */
export const SlowRow: React.FC<{ value?: SlowMotion; onChange: (slow: SlowMotion | undefined) => void }> = ({ value, onChange }) => (
  <div className="flex items-center gap-2 min-h-[26px]" title="In the MP4. The preview holds each frame.">
    <span className="ve-small w-[84px] shrink-0 text-right text-[11px] text-slate-400">Slow motion</span>
    <Select
      size="sm"
      ariaLabel="Slow motion"
      className="flex-1 min-w-0"
      value={value ?? 'repeat'}
      onChange={(v) => onChange(isSlowMotion(v) ? v : undefined)}
      options={[
        { value: 'repeat', label: 'Repeat frames', description: 'As it was shot; can look jerky' },
        { value: 'blend', label: 'Blend frames', description: 'Each melts into the next' },
        { value: 'smooth', label: 'Smooth', description: 'Makes the frames between. The MP4 takes much longer' },
      ]}
    />
  </div>
);

type Ramp = { t: number; v: number }[];
/** A speed ramp over `length` seconds; `into`: how far in the playhead is, null when it is elsewhere. */
export const RampCard: React.FC<{ ramp: Ramp | null; length: number; into: number | null; speed?: number; onChange: (ramp: Ramp | undefined) => void; note: string; focusKey?: number; slow?: SlowMotion; onSlow?: (slow: SlowMotion | undefined) => void }> = ({ ramp, length, into, speed = 1, onChange, note, focusKey, slow, onSlow }) => (
  <InspectorCard
    icon={Gauge}
    title="Speed ramp"
    focusKey={focusKey}
    value={ramp ? `${ramp.length} points · ${Math.min(...ramp.map((p) => p.v))}× – ${Math.max(...ramp.map((p) => p.v))}×` : 'none'}
    open={Boolean(ramp)}
    onReset={() => onChange(undefined)}
    resetDisabled={!ramp}
    resetTip="One speed all through"
  >
    <div className="grid grid-cols-2 gap-1">
      {RAMP_PRESETS.map((r) => (
        <button key={r.id} type="button" onClick={() => onChange(cleanRamp(r.points(length)) ?? undefined)} className="h-7 px-1.5 rounded-md border border-edge text-[11px] text-slate-200 hover:bg-white/5 truncate cursor-default">
          {r.label}
        </button>
      ))}
    </div>
    {into !== null && (
      <InspectorRange
        label="Speed here"
        value={rampSpeedAt(ramp, into)}
        min={0.1}
        max={8}
        step={0.05}
        shown={`${rampSpeedAt(ramp, into).toFixed(2)}×`}
        onChange={(v) => {
          const at = Math.round(into * 1000) / 1000;
          const points = (ramp ?? [{ t: 0, v: speed }, { t: length, v: speed }]).filter((p) => Math.abs(p.t - at) > 0.05);
          onChange(cleanRamp([...points, { t: at, v }]) ?? [{ t: 0, v }, { t: length, v: v + 0.001 }]);
        }}
        def={1}
      />
    )}
    {ramp && onSlow && <SlowRow value={slow} onChange={onSlow} />}
    <p className="text-[11px] text-slate-500">{into !== null ? 'Move the playhead and set the speed there: it glides from point to point.' : 'Put the playhead over it to set the speed at a moment.'} {note}</p>
  </InspectorCard>
);

/** A card the Library opened: its title, and a number that changes each time. */
export type CardFocus = { card: string; n: number } | null;

/**
 * The clip's effects in the Inspector: speed ramp, green screen, glitch,
 * motion blur, camera shake, split screen and following a thing. Each is an
 * ordinary setting or keyframes on the clip, drawn the same in the preview
 * and the MP4 (server/lib/clipFx.js).
 */
export const ClipFxCards: React.FC<{
  clip: VideoInsert;
  limit: number;
  playhead: number;
  /** The frame's width ÷ height (the MP4's). */
  frameAspect: number;
  onChange: (clip: VideoInsert) => void;
  tracker?: TextTracker;
  videoUrl?: string | null;
  /** Speed ramp and split screen sit with the picture's size and speed ('video'); the rest are the Effects tab. */
  part: 'video' | 'effects';
  focus?: CardFocus;
  onSeek?: (time: number) => void;
}> = ({ clip, limit, playhead, frameAspect, onChange, tracker, videoUrl, part, focus, onSeek }) => {
  const lit = (card: string) => (focus?.card === card ? focus.n : 0);
  const aspect = useAspect(clip);
  const [shake, setShake] = useState(SHAKE_KINDS[0].id);
  const [shakeStrength, setShakeStrength] = useState(1);
  const [slot, setSlot] = useState(SPLIT_SLOTS[0].id);
  const end = videoInsertEnd(clip, limit);
  const length = Math.max(0.05, end - clip.start);
  const ramp = cleanRamp(clip.ramp);
  const under = playhead >= clip.start && playhead < end;
  const keys = cleanKeys(clip.keys);
  const base = keyBase(clip);
  const isVideo = !clip.still && !clip.freeze;

  const addShake = (whole: boolean) => onChange(whole ? shakeClip(clip, limit, shake, shakeStrength) : shakeClip(clip, limit, shake, shakeStrength, playhead, Math.min(end, playhead + 0.6)));

  return (
    <>
      {part === 'video' && isVideo && (
        <RampCard
          ramp={ramp}
          length={length}
          into={under ? playhead - clip.start : null}
          speed={clip.speed ?? 1}
          onChange={(next) => onChange({ ...clip, ramp: next })}
          slow={clip.slow}
          onSlow={(slow) => onChange({ ...clip, slow })}
          focusKey={lit('Speed ramp')}
          note="Its own sound is silent while it ramps."
        />
      )}

      {part === 'effects' && (
      <>
      <VideoEffectsCard
        effects={cleanEffects(clip.effects)}
        onChange={(effects) => onChange({ ...clip, effects, effectsFrom: effects ? clip.effectsFrom : undefined })}
        time={under ? playhead - clip.start + (clip.effectsFrom ?? 0) : null}
        onSeek={onSeek && ((t) => onSeek(clip.start + t - (clip.effectsFrom ?? 0)))}
        aspect={aspect ?? 16 / 9}
        focusKey={lit('Motion effects')}
      />
      <ChromaCard chroma={clip.chroma} onChange={(chroma) => onChange({ ...clip, chroma })} focusKey={lit('Green screen')} tip="That colour goes see-through, showing the tracks under it." />
      <GlitchCard glitch={clip.glitch} onChange={(glitch) => onChange({ ...clip, glitch })} focusKey={lit('Glitch')} />
      <MotionBlurCard amount={clip.motionBlur} onChange={(motionBlur) => onChange({ ...clip, motionBlur })} focusKey={lit('Motion blur')} tip="The MP4 blends neighbouring frames, so anything fast smears. The preview shows it on the clip's own keyframed moves." />

      <InspectorCard icon={Vibrate} title="Camera shake" focusKey={lit('Camera shake')} value={SHAKE_KINDS.find((k) => k.id === shake)?.label}>
        <Select size="sm" value={shake} onChange={setShake} options={SHAKE_KINDS.map((k) => ({ value: k.id, label: k.label, description: k.hint }))} ariaLabel="Kind of shake" />
        <InspectorRange label="Strength" value={shakeStrength} min={0.1} max={2} step={0.05} shown={`${Math.round(shakeStrength * 100)} %`} onChange={setShakeStrength} def={1} />
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => addShake(true)} className="h-7 px-2.5 rounded-lg border border-violet-400/60 text-[11.5px] text-violet-100 hover:bg-violet-500/15 cursor-default">
            Whole clip
          </button>
          <button type="button" disabled={!under} onClick={() => addShake(false)} title={under ? 'Half a second from the playhead' : 'Put the playhead over the clip'} className="h-7 px-2.5 rounded-lg border border-edge text-[11.5px] text-slate-200 hover:bg-white/5 disabled:opacity-40 cursor-default">
            At playhead
          </button>
        </div>
        <p className="text-[11px] text-slate-500">Made of Position and Rotation keyframes, so the Transform diamonds show and change them. It zooms in a touch so no edge shows.</p>
      </InspectorCard>

      </>
      )}

      {part === 'video' && (
      <InspectorCard icon={Columns2} title="Split screen" focusKey={lit('Split screen')} value={aspect ? undefined : 'reading…'}>
        <Select size="sm" value={slot} onChange={setSlot} options={SPLIT_SLOTS.map((s) => ({ value: s.id, label: s.label }))} ariaLabel="Part of the frame" />
        <button
          type="button"
          disabled={!aspect}
          onClick={() => {
            const placed = splitPlace(slot, aspect ?? 16 / 9, frameAspect);
            onChange({ ...clip, transform: placed.transform, crop: placed.crop });
          }}
          className="self-start h-7 px-2.5 rounded-lg border border-violet-400/60 text-[11.5px] text-violet-100 hover:bg-violet-500/15 disabled:opacity-40 cursor-default"
        >
          Fill this part
        </button>
        <p className="text-[11px] text-slate-500">The clip is cut to that part's shape and fills it. Put another clip on another track in the other part.</p>
      </InspectorCard>

      )}

      {part === 'effects' && tracker && videoUrl && (
        <InspectorCard icon={Activity} title="Follow a thing" focusKey={lit('Follow a thing')} value={tracker.progress !== null ? `looking ${Math.round(tracker.progress * 100)} %` : undefined}>
          <button
            type="button"
            disabled={tracker.progress !== null}
            onClick={() => {
              const t = clipTransform(clip);
              const at = transformAt(t, keys, clip.start - base);
              tracker.run({ url: videoUrl, start: clip.start, end, x: 0.5 + at.x, y: 0.5 + at.y, mode: 'spot' }, (k) => {
                // The thing's place (0–1) as the clip's offset from the middle, on the clip's own key clock.
                const toKeys = (list: { t: number; v: number }[]) => list.map((p) => ({ t: Math.round((clip.start + p.t - base) * 1000) / 1000, v: Math.round((p.v - 0.5) * 1e4) / 1e4, e: 'inOut' as const }));
                onChange({ ...clip, keys: cleanKeys({ ...(keys ?? {}), x: toKeys(k.x), y: toKeys(k.y) }) ?? undefined });
              });
            }}
            className="self-start h-7 px-2.5 rounded-lg border border-violet-400/60 text-[11.5px] text-violet-100 hover:bg-violet-500/15 disabled:opacity-40 cursor-default"
          >
            Follow the thing under it
          </button>
          {tracker.note && <p className="text-[10.5px] leading-snug text-slate-400">{tracker.note}</p>}
          <p className="text-[11px] text-slate-500">Place the clip's middle on a thing in the main video at its start (a hand, a sign); it then moves with that thing.</p>
        </InspectorCard>
      )}
    </>
  );
};

import React, { useEffect, useState } from 'react';
import { Activity, Columns2, Gauge, Scan, Vibrate, Wind, Zap } from 'lucide-react';
import { InspectorCard, InspectorRange } from './InspectorCard';
import { Select } from './Select';
import type { TextTracker } from './AutoTools';
import { RAMP_PRESETS, SHAKE_KINDS, SPLIT_SLOTS, cleanRamp, rampSpeedAt, shakeKeys, splitPlace } from '../server/lib/clipFx.js';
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
}> = ({ clip, limit, playhead, frameAspect, onChange, tracker, videoUrl }) => {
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

  const addShake = (whole: boolean) => {
    const t0 = whole ? clip.start - base : playhead - base;
    const t1 = whole ? end - base : Math.min(end - base, t0 + 0.6);
    const at = transformAt(clipTransform(clip), keys, t0);
    const k = shakeKeys(shake, t0, t1, shakeStrength, Math.round(clip.start * 1000) % 9973, { x: at.x, y: at.y, rotation: at.rotation });
    // A shaking picture shows its edges: a touch bigger keeps the frame filled.
    const t = clipTransform(clip);
    onChange({ ...clip, keys: mergeKeys(keys, k as Partial<Record<'x' | 'y' | 'rotation', Keyframe[]>>, t0, t1), transform: { ...t, zoom: Math.max(t.zoom, 1.06) } });
  };

  return (
    <>
      {isVideo && (
        <InspectorCard
          icon={Gauge}
          title="Speed ramp"
          value={ramp ? `${ramp.length} points · ${Math.min(...ramp.map((p) => p.v))}× – ${Math.max(...ramp.map((p) => p.v))}×` : 'none'}
          open={Boolean(ramp)}
          onReset={() => onChange({ ...clip, ramp: undefined })}
          resetDisabled={!ramp}
          resetTip="One speed all through"
        >
          <div className="grid grid-cols-2 gap-1">
            {RAMP_PRESETS.map((r) => (
              <button key={r.id} type="button" onClick={() => onChange({ ...clip, ramp: cleanRamp(r.points(length)) })} className="h-7 px-1.5 rounded-md border border-edge text-[11px] text-slate-200 hover:bg-white/5 truncate cursor-default">
                {r.label}
              </button>
            ))}
          </div>
          {under && (
            <InspectorRange
              label="Speed here"
              value={rampSpeedAt(ramp, playhead - clip.start)}
              min={0.1}
              max={8}
              step={0.05}
              shown={`${rampSpeedAt(ramp, playhead - clip.start).toFixed(2)}×`}
              onChange={(v) => {
                const at = Math.round((playhead - clip.start) * 1000) / 1000;
                const points = (ramp ?? [{ t: 0, v: clip.speed ?? 1 }, { t: length, v: clip.speed ?? 1 }]).filter((p) => Math.abs(p.t - at) > 0.05);
                onChange({ ...clip, ramp: cleanRamp([...points, { t: at, v }]) ?? [{ t: 0, v }, { t: length, v: v + 0.001 }] });
              }}
              def={1}
            />
          )}
          <p className="text-[11px] text-slate-500">{under ? 'Move the playhead and set the speed there: it glides from point to point.' : 'Put the playhead over the clip to set the speed at a moment.'} Its own sound is silent while it ramps.</p>
        </InspectorCard>
      )}

      <InspectorCard
        icon={Scan}
        title="Green screen"
        value={clip.chroma ? `${KEY_COLOURS.find((k) => k.color === clip.chroma!.color)?.label ?? clip.chroma.color} out` : 'off'}
        open={Boolean(clip.chroma)}
        on={Boolean(clip.chroma)}
        onToggle={(on) => onChange({ ...clip, chroma: on ? { color: '#00ff00', strength: 0.5, spill: 0.5 } : undefined })}
      >
        {clip.chroma && (
          <>
            <div className="flex items-center gap-1.5 text-[12px]">
              <span className="w-[76px] shrink-0 text-slate-400">Colour out</span>
              {KEY_COLOURS.map((k) => (
                <button
                  key={k.color}
                  type="button"
                  title={k.label}
                  aria-label={`${k.label} out`}
                  onClick={() => onChange({ ...clip, chroma: { ...clip.chroma!, color: k.color } })}
                  className={`w-6 h-6 rounded-full border-2 cursor-default ${clip.chroma!.color === k.color ? 'border-violet-400' : 'border-transparent'}`}
                  style={{ background: k.color }}
                />
              ))}
              <input type="color" value={clip.chroma.color} onChange={(e) => onChange({ ...clip, chroma: { ...clip.chroma!, color: e.currentTarget.value.toLowerCase() } })} aria-label="Any colour out" className="w-7 h-6 rounded border border-edge bg-transparent cursor-default" />
            </div>
            <InspectorRange label="Strength" value={clip.chroma.strength} min={0} max={1} step={0.01} shown={`${Math.round(clip.chroma.strength * 100)} %`} onChange={(strength) => onChange({ ...clip, chroma: { ...clip.chroma!, strength } })} def={0.5} />
            <InspectorRange label="Spill" value={clip.chroma.spill} min={0} max={1} step={0.01} shown={`${Math.round(clip.chroma.spill * 100)} %`} onChange={(spill) => onChange({ ...clip, chroma: { ...clip.chroma!, spill } })} def={0.5} />
            <p className="text-[11px] text-slate-500">That colour goes see-through, showing the tracks under it. Spill takes the green glow off hair and edges.</p>
          </>
        )}
      </InspectorCard>

      <InspectorCard
        icon={Zap}
        title="Glitch"
        value={clip.glitch ? `about every ${clip.glitch.every.toFixed(1)} s` : 'off'}
        open={Boolean(clip.glitch)}
        on={Boolean(clip.glitch)}
        onToggle={(on) => onChange({ ...clip, glitch: on ? { amount: 0.5, every: 1.2, seed: Math.round(Math.random() * 1e5) } : undefined })}
      >
        {clip.glitch && (
          <>
            <InspectorRange label="Strength" value={clip.glitch.amount} min={0.05} max={1} step={0.01} shown={`${Math.round(clip.glitch.amount * 100)} %`} onChange={(amount) => onChange({ ...clip, glitch: { ...clip.glitch!, amount } })} def={0.5} />
            <InspectorRange label="Every" value={clip.glitch.every} min={0.2} max={6} step={0.1} shown={`${clip.glitch.every.toFixed(1)} s`} onChange={(every) => onChange({ ...clip, glitch: { ...clip.glitch!, every } })} def={1.2} />
            <button type="button" onClick={() => onChange({ ...clip, glitch: { ...clip.glitch!, seed: (clip.glitch!.seed + 1) % 1e6 } })} className="self-start h-7 px-2.5 rounded-lg border border-edge text-[11.5px] text-slate-200 hover:bg-white/5 cursor-default">
              Other moments
            </button>
          </>
        )}
      </InspectorCard>

      <InspectorCard icon={Wind} title="Motion blur" value={clip.motionBlur ? `${Math.round(clip.motionBlur * 100)} %` : 'off'} open={Boolean(clip.motionBlur)} on={Boolean(clip.motionBlur)} onToggle={(on) => onChange({ ...clip, motionBlur: on ? 0.5 : undefined })}>
        {clip.motionBlur ? (
          <>
            <InspectorRange label="Amount" value={clip.motionBlur} min={0.05} max={1} step={0.01} shown={`${Math.round(clip.motionBlur * 100)} %`} onChange={(motionBlur) => onChange({ ...clip, motionBlur })} def={0.5} />
            <p className="text-[11px] text-slate-500">The MP4 blends neighbouring frames, so anything fast smears. The preview shows it on the clip's own keyframed moves.</p>
          </>
        ) : null}
      </InspectorCard>

      <InspectorCard icon={Vibrate} title="Camera shake" value={SHAKE_KINDS.find((k) => k.id === shake)?.label}>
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

      <InspectorCard icon={Columns2} title="Split screen" value={aspect ? undefined : 'reading…'}>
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

      {tracker && videoUrl && (
        <InspectorCard icon={Activity} title="Follow a thing" value={tracker.progress !== null ? `looking ${Math.round(tracker.progress * 100)} %` : undefined}>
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

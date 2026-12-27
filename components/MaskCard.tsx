import React from 'react';
import { Circle, Contrast, PenTool, Square, Trash2 } from 'lucide-react';
import { InspectorCard, InspectorRange, InspectorRow } from './InspectorCard';
import { KeyedRange } from './KeyedRange';
import { RowTail, type KeyControl } from './RowTail';
import { Select } from './Select';
import { FollowCard, type Follower } from './FollowThing';
import type { ClipMask } from '../services/clipMask';
import type { KeyEase } from '../services/videoEdit';
import type { Ease, MaskMode } from '../services/comp/model';
import { MASK_COLOURS, MASK_MODES, MASK_NUMBERS, MOST_MASKS, boxOf, boxTo, cleanMasks, easeMaskKey, fromOldMask, keptPath, maskKeyAt, maskKeys, maskValue, newMask, seenPath, setMask, stickMask, toggleMaskKey, type MaskNumber, type PathMask } from '../services/clipMasks';

/*
 * Masks in the Inspector, a clip's or a stretch of V1's: a list, and the
 * picked one's settings. Its shape is changed on the picture
 * (components/MaskOverlay.tsx).
 */

/** How the picture and the Inspector know which mask is being changed. */
export interface MaskDesk {
  picked: string | null;
  onPick: (id: string | null) => void;
  /** The pen is out: the next mask is being drawn. */
  pen: boolean;
  onPen: (on: boolean) => void;
  follower: Follower;
  /** The mask a box is being drawn for. */
  sticking: string | null;
  onStick: (id: string) => void;
  onStickLeave: () => void;
}

const EASE: Record<KeyEase, Ease> = { linear: 'linear', in: [0.42, 0, 1, 1], out: [0, 0, 0.58, 1], inOut: [0.42, 0, 0.58, 1], hold: 'hold' };
const easeName = (e: Ease | undefined): KeyEase => (Object.entries(EASE).find(([, v]) => JSON.stringify(v) === JSON.stringify(e ?? 'linear'))?.[0] as KeyEase) ?? 'linear';
const NUMBERS: { k: MaskNumber; label: string; min: number; max: number; unit: string }[] = [
  { k: 'feather', label: 'Soft edge', min: 0, max: 300, unit: ' px' },
  { k: 'expansion', label: 'Expansion', min: -150, max: 150, unit: ' px' },
  { k: 'opacity', label: 'Opacity', min: 0, max: 100, unit: ' %' },
];

export const MaskCard: React.FC<{
  masks?: PathMask[];
  onChange: (masks: PathMask[] | undefined) => void;
  /** The one ellipse or rectangle a clip had before these; `null` with it: opened, or taken off. */
  old?: { mask: ClipMask; onChange: (masks: PathMask[] | undefined) => void } | null;
  /** Its picture moves, so there may be a thing in it to go with. */
  moves: boolean;
  /** 'clip' or 'video', for the words. */
  what: string;
  desk: MaskDesk;
  /** The playhead on the masks' own clock, and whether it is over what they are on. */
  time: number;
  under: boolean;
  onSeek: (t: number) => void;
  /** The clip's own picture's width ÷ height. */
  aspect: number;
  focusKey?: number;
  /** The stretch these are on, when it is not all that is picked. */
  where?: string;
  /** More rows at its end, once there is a mask. */
  children?: React.ReactNode;
}> = ({ masks: given, onChange, old = null, moves, what, desk, time, under, onSeek, aspect, focusKey, where, children }) => {
  const masks = cleanMasks(given) ?? [];
  const save = (next: PathMask[]) => onChange(next.length ? next : undefined);
  const put = (m: PathMask) => save(masks.map((x) => (x.id === m.id ? m : x)));
  const m = masks.find((x) => x.id === desk.picked) ?? null;
  const add = (shape: 'ellipse' | 'rect') => {
    const made = newMask(shape, aspect, masks.length);
    save([...masks, made]);
    desk.onPick(made.id);
  };
  const full = masks.length >= MOST_MASKS;
  const off = under ? null : `Put the playhead over this ${what} to set a keyframe`;
  const keyed = (mask: PathMask, k: 'path' | MaskNumber): KeyControl => {
    const keys = maskKeys(mask, k);
    const here = maskKeyAt(mask, k, time);
    const before = [...keys].reverse().find((key) => key.t < time - 0.02);
    const after = keys.find((key) => key.t > time + 0.02);
    return {
      state: !keys.length ? 'none' : here ? 'on' : 'off',
      onToggle: () => put(toggleMaskKey(mask, k, time)),
      onPrev: before ? () => onSeek(before.t) : null,
      onNext: after ? () => onSeek(after.t) : null,
      blocked: off,
      ease: here ? easeName(here.e) : null,
      onEase: here ? (e) => put(easeMaskKey(mask, k, time, EASE[e])) : null,
    };
  };
  const tool = 'flex-1 h-7 rounded-[3px] text-[11.5px] flex items-center justify-center gap-1.5 whitespace-nowrap cursor-default border border-black/60 bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-40';
  const seen = m ? seenPath(m, time) : null;
  const box = seen ? boxOf(seen) : null;
  const place = (to: Parameters<typeof boxTo>[1]) => m && seen && put(setMask(m, 'path', keptPath(m, time, boxTo(seen, to)), time));
  const percent = (v: number) => `${Math.round(v * 100)} %`;
  return (
    <InspectorCard
      icon={Contrast}
      title="Masks"
      focusKey={focusKey}
      value={where ?? (masks.length ? `${masks.length}` : old ? '1' : 'none')}
      onReset={() => {
        desk.onPick(null);
        if (old) old.onChange(undefined);
        else onChange(undefined);
      }}
      resetDisabled={!masks.length && !old}
      resetTip="No masks: all of it shows"
    >
      <div className="flex items-center gap-1" role="group" aria-label="New mask">
        <button type="button" className={tool} disabled={full} onClick={() => add('ellipse')} title="A round mask in the middle, to change on the picture">
          <Circle className="w-3.5 h-3.5" /> Ellipse
        </button>
        <button type="button" className={tool} disabled={full} onClick={() => add('rect')} title="A rectangle in the middle, to change on the picture">
          <Square className="w-3.5 h-3.5" /> Rectangle
        </button>
        <button type="button" className={`${tool} ${desk.pen ? '!border-amber-300 !bg-amber-400/15 !text-amber-100' : ''}`} aria-pressed={desk.pen} disabled={full || !under} onClick={() => desk.onPen(!desk.pen)} title={under ? 'Draw any shape on the picture: click for a corner, drag for a curve' : `Put the playhead over this ${what} first`}>
          <PenTool className="w-3.5 h-3.5" /> Pen
        </button>
      </div>

      {old && (
        <div className="flex items-center gap-2 text-[11.5px] text-slate-300">
          <span className="flex-1 min-w-0 truncate">{old.mask.shape === 'ellipse' ? 'Ellipse' : 'Rectangle'}, made before</span>
          <button
            type="button"
            className="h-7 px-2.5 rounded-[3px] border border-violet-400/60 text-violet-100 hover:bg-violet-500/15 whitespace-nowrap cursor-default"
            title="Makes it one of these masks, to change on the picture, with keyframes; its edge may look a touch different"
            onClick={() => {
              const made = fromOldMask(old.mask, aspect);
              old.onChange([made, ...masks].slice(0, MOST_MASKS));
              desk.onPick(made.id);
            }}
          >
            Open to change
          </button>
        </div>
      )}

      {masks.length > 0 && (
        <ul className="flex flex-col gap-px" aria-label="Masks, from the first drawn">
          {masks.map((x, k) => {
            const picked = x.id === m?.id;
            return (
              <li key={x.id} className={`flex items-center gap-1.5 h-8 px-1.5 rounded-[3px] ${picked ? 'bg-violet-500/20' : 'hover:bg-white/5'}`}>
                <button type="button" aria-pressed={picked} onClick={() => desk.onPick(picked ? null : x.id)} className="flex-1 min-w-0 h-full flex items-center gap-2 text-left text-[12px] text-slate-100 cursor-default" title={picked ? 'Leave it' : 'Change this mask'}>
                  <span aria-hidden="true" className="w-2.5 h-2.5 rounded-[2px] shrink-0" style={{ background: MASK_COLOURS[k % MASK_COLOURS.length] }} />
                  <span className="truncate">{x.name ?? `Mask ${k + 1}`}</span>
                </button>
                <span className="w-[104px] shrink-0 min-w-0 overflow-hidden">
                  <Select size="sm" value={x.mode ?? 'add'} onChange={(mode) => put({ ...x, mode: mode as MaskMode })} options={MASK_MODES.map(({ id, label }) => ({ value: id, label }))} title={MASK_MODES.find(({ id }) => id === (x.mode ?? 'add'))?.hint} ariaLabel={`How ${x.name ?? `mask ${k + 1}`} counts`} />
                </span>
                <button type="button" aria-pressed={Boolean(x.inverted)} aria-label="Turn inside out" title="Turn inside out: everything but the shape" onClick={() => put({ ...x, inverted: x.inverted ? undefined : true })} className={`w-6 h-6 grid place-items-center rounded-[3px] cursor-default ${x.inverted ? 'text-amber-300 bg-amber-400/15' : 'text-slate-400 hover:text-white'}`}>
                  <Contrast className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${x.name ?? `mask ${k + 1}`}`}
                  title="Delete this mask"
                  onClick={() => {
                    if (picked) desk.onPick(null);
                    save(masks.filter((y) => y.id !== x.id));
                  }}
                  className="w-6 h-6 grid place-items-center rounded-[3px] text-slate-400 hover:text-rose-300 cursor-default"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {m && box && (
        <>
          <div className="flex items-center gap-1.5 h-[26px]">
            <span className="ve-small w-[84px] shrink-0 text-right text-[11px] text-slate-400">Shape</span>
            <span className="flex-1 min-w-0 truncate text-[11.5px] text-slate-300">{seenPath(m, time).v.length} points{maskKeys(m, 'path').length ? ` · ${maskKeys(m, 'path').length} keyframe${maskKeys(m, 'path').length === 1 ? '' : 's'}` : ''}</span>
            <RowTail label="the shape" keyed={keyed(m, 'path')} />
          </div>
          <InspectorRange label="Across" value={box.x} min={-0.2} max={1.2} step={0.005} shown={percent(box.x)} onChange={(x) => place({ x })} />
          <InspectorRange label="Down" value={box.y} min={-0.2} max={1.2} step={0.005} shown={percent(box.y)} onChange={(y) => place({ y })} />
          <InspectorRange label="Width" value={box.w} min={0.02} max={1.5} step={0.005} shown={percent(box.w)} onChange={(w) => place({ w })} />
          <InspectorRange label="Height" value={box.h} min={0.02} max={1.5} step={0.005} shown={percent(box.h)} onChange={(h) => place({ h })} />
          {NUMBERS.map(({ k, label, min, max, unit }) => {
            const v = maskValue(m, k, time);
            return <KeyedRange key={k} label={label} value={v} min={min} max={max} step={1} shown={`${Math.round(v)}${unit}`} box={{ scale: 1, unit }} onChange={(next) => put(setMask(m, k, next, time))} keyed={keyed(m, k)} def={MASK_NUMBERS[k][2]} />;
          })}
          {moves && (
            <>
              <InspectorRow label={<span className="text-slate-200">Stick to a thing in this {what}</span>}>{null}</InspectorRow>
              <FollowCard bare id={m.id} what="mask" follow={m.follow} follower={desk.follower} picking={desk.sticking === m.id} onPick={() => desk.onStick(m.id)} onLeave={desk.onStickLeave} onChange={(follow) => put(follow ? { ...m, follow } : stickMask(m, undefined, time))} />
            </>
          )}
        </>
      )}
      {masks.length > 0 && children}
      <p className="text-[11px] leading-snug text-slate-500">
        {m ? 'On the picture: drag the shape or its points; double-click the line to add a point, a point to make it a curve or a corner.' : 'Only what is inside a mask shows. Masks go on the picture before its effects; the MP4 cuts the same shape.'}
      </p>
    </InspectorCard>
  );
};

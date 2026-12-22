import React, { useMemo, useRef, useState } from 'react';
import { LogIn, LogOut, RefreshCw, Save } from 'lucide-react';
import { PRESETS, presetById, presetInMs, presetOutMs, presetStepMs, type MotionOrder, type MotionOut, type MotionSettings } from '../services/motion/play';
import { EASE, type Bezier } from '../services/motion/anim';
import { OWN_MOTION } from '../services/captionStyle';
import { InspectorCard as Card } from './InspectorCard';
import { LookChoice, LookRow, LookSlider } from './TextLookSections';
import { Select } from './Select';

/*
 * The Inspector's Motion: how the picked animation comes in and goes, set by
 * hand (MotionCaption's Animation tab). Length, the gap between letters, which
 * letter goes first and a speed curve to bend for each; another one of the
 * same kind; and the whole set kept under a name (Mine) for any project.
 */

export type MotionTune = Partial<MotionSettings>;

/* ---------- Mine: animations kept with their settings ---------- */

export interface MineMotion {
  name: string;
  id: string;
  tune: MotionTune;
}

const MINE_KEY = 'dhvani.motion.mine';
export const readMine = (): MineMotion[] => {
  try {
    const list = JSON.parse(localStorage.getItem(MINE_KEY) ?? '[]');
    return Array.isArray(list)
      ? list.filter((m): m is MineMotion => m && typeof m.name === 'string' && typeof m.id === 'string' && Boolean(presetById(m.id)) && typeof m.tune === 'object').slice(0, 60)
      : [];
  } catch {
    return [];
  }
};
const writeMine = (list: MineMotion[]) => {
  try {
    localStorage.setItem(MINE_KEY, JSON.stringify(list));
  } catch {
    // Kept for this window only.
  }
  window.dispatchEvent(new Event('dhvani-motion-mine'));
};
/** Keeps one under its name (a same name is replaced). */
export const keepMine = (m: MineMotion) => writeMine([m, ...readMine().filter((x) => x.name !== m.name)].slice(0, 60));
export const dropMine = (name: string) => writeMine(readMine().filter((x) => x.name !== name));

/* ---------- curves ---------- */

const CURVES: [string, Bezier, string][] = [
  ['Even', EASE.linear, 'The same speed all the way'],
  ['Smooth', EASE.out, 'Quick, then glides into place'],
  ['Snap', [0.85, 0, 0.15, 1], 'Slow, a quick snap, slow again'],
  ['Ease in', EASE.in, 'Starts slowly and speeds up'],
  ['Bounce', EASE.back, 'Goes a little past and settles back'],
  ['Spring', [0.5, 1.9, 0.4, 0.85], 'Springs well past and back'],
];
const same = (a: Bezier | undefined, b: Bezier) => Boolean(a) && a!.every((v, i) => Math.abs(v - b[i]) < 1e-3);

/** A speed curve to bend: drag either white point; the line shows how far along it is over time. */
export const CurveEdit: React.FC<{ value: Bezier; onChange: (b: Bezier) => void; label: string }> = ({ value, onChange, label }) => {
  const W = 200;
  const H = 92;
  const pad = 10;
  const top = 18;
  const bottom = H - 18;
  const x = (v: number) => pad + v * (W - pad * 2);
  const y = (v: number) => bottom - v * (bottom - top);
  const svg = useRef<SVGSVGElement>(null);
  const drag = (handle: 0 | 1) => (e: React.PointerEvent) => {
    e.preventDefault();
    const el = svg.current;
    if (!el) return;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const px = ((ev.clientX - r.left) / r.width) * W;
      const py = ((ev.clientY - r.top) / r.height) * H;
      const vx = Math.min(1, Math.max(0, (px - pad) / (W - pad * 2)));
      const vy = Math.min(2, Math.max(-1, (bottom - py) / (bottom - top)));
      const round = (n: number) => Math.round(n * 100) / 100;
      const next: Bezier = handle === 0 ? [round(vx), round(vy), value[2], value[3]] : [value[0], value[1], round(vx), round(vy)];
      value = next;
      onChange(next);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };
  const [x1, y1, x2, y2] = value;
  return (
    <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="w-full h-[92px] rounded-[3px] border border-[#2a2c32] bg-[#0b0c0e] touch-none select-none" role="img" aria-label={label}>
      <path d={`M${pad} ${top} H${W - pad} M${pad} ${bottom} H${W - pad}`} stroke="#26282c" />
      <text x={pad + 2} y={bottom - 4} fill="#5a5d66" fontSize="9">
        start
      </text>
      <text x={W - pad - 22} y={top + 10} fill="#5a5d66" fontSize="9">
        end
      </text>
      <line x1={x(0)} y1={y(0)} x2={x(x1)} y2={y(y1)} stroke="#5a5d66" />
      <line x1={x(1)} y1={y(1)} x2={x(x2)} y2={y(y2)} stroke="#5a5d66" />
      <path d={`M${x(0)} ${y(0)} C ${x(x1)} ${y(y1)}, ${x(x2)} ${y(y2)}, ${x(1)} ${y(1)}`} stroke="#818cf8" strokeWidth="2" fill="none" />
      {([0, 1] as const).map((h) => (
        <circle
          key={h}
          cx={x(h ? x2 : x1)}
          cy={y(h ? y2 : y1)}
          r={5.5}
          fill="#fff"
          className="cursor-grab"
          onPointerDown={drag(h)}
          aria-label={h ? 'End handle' : 'Start handle'}
        />
      ))}
    </svg>
  );
};

const CurveRow: React.FC<{ value: Bezier | undefined; onChange: (b: Bezier | undefined) => void; label: string }> = ({ value, onChange, label }) => {
  const [open, setOpen] = useState(false);
  const named = CURVES.find(([, b]) => same(value, b))?.[0];
  return (
    <>
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="w-[78px] shrink-0 text-[12px] text-slate-400 truncate">Curve</span>
        <span className="flex-1 min-w-0 flex flex-wrap gap-1" role="group" aria-label={label}>
          <button
            type="button"
            aria-pressed={!value}
            onClick={() => onChange(undefined)}
            title="Each animation's own curve"
            className={`h-[22px] px-1.5 rounded-[3px] border text-[11px] cursor-default ${!value ? 'border-indigo-400/70 bg-indigo-500/15 text-white' : 'border-[#2a2c32] text-slate-400 hover:text-slate-200'}`}
          >
            As made
          </button>
          {CURVES.map(([name, b, tip]) => (
            <button
              key={name}
              type="button"
              aria-pressed={named === name}
              onClick={() => onChange(b)}
              title={tip}
              className={`h-[22px] px-1.5 rounded-[3px] border text-[11px] cursor-default ${named === name ? 'border-indigo-400/70 bg-indigo-500/15 text-white' : 'border-[#2a2c32] text-slate-400 hover:text-slate-200'}`}
            >
              {name}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={open}
            onClick={() => setOpen((v) => !v)}
            title="Bend the curve by hand"
            className={`h-[22px] px-1.5 rounded-[3px] border text-[11px] cursor-default ${open ? 'border-slate-500 text-white' : 'border-[#2a2c32] text-slate-400 hover:text-slate-200'}`}
          >
            {value && !named ? 'Own ✎' : 'Bend ✎'}
          </button>
        </span>
      </div>
      {open && <CurveEdit value={value ?? EASE.out} onChange={onChange} label={`${label}: drag the white points`} />}
    </>
  );
};

/* ---------- the cards ---------- */

const LEAVES: [MotionOut, string, string][] = [
  ['preset', 'Same', 'Goes the way the animation itself goes'],
  ['fade', 'Fade', 'Fades away'],
  ['slide', 'Slide', 'Slides down as it fades'],
  ['zoom', 'Zoom', 'Shrinks as it fades'],
  ['none', 'None', 'Just disappears at its end'],
];
const ORDERS: [MotionOrder, string, string][] = [
  ['ltr', 'Start', 'From the start: the first letter first'],
  ['rtl', 'End', 'From the end: the last letter first'],
  ['center', 'Middle', 'From the middle letters out to both ends'],
  ['random', 'Shuffle', 'In a shuffled order'],
];

const howLong = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);

/** Another animation of the same kind, never the one there now. */
export const sameMoodOf = (id: string): string => {
  const p = presetById(id);
  const pool = PRESETS.filter((x) => x.id !== id && (!p || x.family === p.family));
  return pool.length ? pool[Math.floor(Math.random() * pool.length)].id : id;
};

export const MotionTuneCards: React.FC<{
  /** The animation now ('' for none). */
  id: string;
  /** What it is on, for the card's header: "all 42 captions", "the picked text". */
  where: string;
  tune: MotionTune;
  onTune: (tune: MotionTune) => void;
  onApply: (id: string) => void;
  /** Every caption gets this one, as set here. */
  onApplyAll?: () => void;
}> = ({ id, where, tune, onTune, onApply, onApplyAll }) => {
  /** The captions' own animation, made of layers in the Animation builder. */
  const own = id === OWN_MOTION;
  const options = useMemo(() => [{ value: '', label: 'None' }, ...(own ? [{ value: OWN_MOTION, label: 'Your own (Animation builder)' }] : []), ...PRESETS.map((p) => ({ value: p.id, label: p.name, group: p.family, find: p.family }))], [own]);
  const [naming, setNaming] = useState<string | null>(null);
  const preset = presetById(id);
  const speed = tune.speed && tune.speed > 0 ? tune.speed : 1;
  const set = (patch: MotionTune) => {
    const next: MotionTune = { ...tune, ...patch };
    for (const k of Object.keys(next) as (keyof MotionTune)[]) if (next[k] === undefined) delete next[k];
    onTune(next);
  };
  const inMs = presetInMs(id);
  const ownOut = presetOutMs(id);
  const step = presetStepMs(id);
  const out = tune.out ?? 'preset';
  const save = () => {
    const name = (naming ?? '').trim();
    if (!name || !id) return;
    keepMine({ name, id, tune });
    setNaming(null);
  };
  return (
    <>
      <Card icon={LogIn} title="Coming in" value={preset ? `${preset.name}${inMs ? ` · ${howLong(inMs / speed)}` : ''}` : own ? 'Your own' : 'None'} foldable={false}>
        <LookRow label="Animation">
          <div className="flex-1 min-w-0 flex items-center gap-1">
            <div className="flex-1 min-w-0">
              <Select value={id} onChange={(v) => v !== OWN_MOTION && onApply(v)} options={options} ariaLabel="Animation" size="sm" className="w-full" searchable />
            </div>
            <button
              type="button"
              disabled={!id}
              onClick={() => onApply(sameMoodOf(id))}
              title="Another animation of the same kind"
              aria-label="Another of the same kind"
              className="w-[26px] h-[26px] shrink-0 rounded border border-[#2a2c32] bg-[#16171b] text-slate-300 hover:text-white grid place-items-center cursor-default disabled:opacity-40"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </LookRow>
        {preset && inMs > 0 && (
          <LookSlider
            label="Length"
            value={Math.round(inMs / speed)}
            min={Math.max(60, Math.round(inMs / 3))}
            max={Math.round(inMs * 4)}
            step={10}
            unit=" ms"
            onChange={(ms) => set({ speed: Math.min(3, Math.max(0.25, inMs / Math.max(1, ms))) })}
            dirty={speed !== 1}
            onReset={() => set({ speed: undefined })}
          />
        )}
        {preset && step > 0 && (
          <>
            <LookSlider
              label="Letter gap"
              value={Math.round(tune.stepMs ?? step / speed)}
              min={0}
              max={300}
              step={5}
              unit=" ms"
              onChange={(ms) => set({ stepMs: ms })}
              dirty={tune.stepMs !== undefined}
              onReset={() => set({ stepMs: undefined })}
            />
            <LookChoice
              label="Order"
              value={tune.order ?? preset.letters?.order ?? 'ltr'}
              options={ORDERS}
              onChange={(order) => set({ order })}
              dirty={tune.order !== undefined}
              onReset={() => set({ order: undefined })}
            />
          </>
        )}
        {preset && <CurveRow label="Coming in curve" value={tune.easeIn} onChange={(easeIn) => set({ easeIn })} />}
      </Card>
      {preset && (
        <Card icon={LogOut} title="Going out" value={out === 'preset' ? (ownOut ? `As made · ${howLong(ownOut / speed)}` : 'As made') : LEAVES.find(([v]) => v === out)?.[1]} foldable={false}>
          <LookChoice label="Leave like" value={out} options={LEAVES} onChange={(v) => set({ out: v === 'preset' ? undefined : v })} dirty={out !== 'preset'} onReset={() => set({ out: undefined })} />
          {out !== 'preset' && out !== 'none' && (
            <LookSlider
              label="Length"
              value={tune.outMs ?? 250}
              min={80}
              max={1500}
              step={10}
              unit=" ms"
              onChange={(outMs) => set({ outMs })}
              dirty={tune.outMs !== undefined && tune.outMs !== 250}
              onReset={() => set({ outMs: undefined })}
            />
          )}
          {out !== 'none' && <CurveRow label="Going out curve" value={tune.easeOut} onChange={(easeOut) => set({ easeOut })} />}
        </Card>
      )}
      {preset && (
        <div className="flex flex-col gap-1.5">
          {naming === null ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setNaming(`${preset.name} · mine`)}
                title="Keeps this animation with its length, letter gap, order, way out and curves under a name: Text effects › Mine, in every project"
                className="h-[26px] px-2.5 rounded-[3px] bg-indigo-500 hover:bg-indigo-400 text-white text-[11px] font-medium flex items-center gap-1.5 cursor-default"
              >
                <Save className="w-3.5 h-3.5" /> Save as Mine…
              </button>
              {onApplyAll && (
                <button type="button" onClick={onApplyAll} title="Every caption gets this animation, as set here" className="h-[26px] px-2.5 rounded-[3px] border border-[#2a2c32] bg-[#16171b] text-slate-200 hover:border-slate-500 text-[11px] cursor-default">
                  Apply to All
                </button>
              )}
              {Object.keys(tune).length > 0 && (
                <button type="button" onClick={() => onTune({})} title="Length, letter gap, order, way out and curves as the animation was made" className="h-[26px] px-2.5 rounded-[3px] border border-[#2a2c32] bg-[#16171b] text-slate-300 hover:border-slate-500 text-[11px] cursor-default">
                  As made
                </button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <input
                autoFocus
                value={naming}
                maxLength={40}
                onChange={(e) => setNaming(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') save();
                  if (e.key === 'Escape') setNaming(null);
                }}
                aria-label="Name"
                className="flex-1 min-w-0 h-[26px] rounded-[3px] border border-[#2a2c32] bg-[#0b0c0e] px-2 text-[11px] text-slate-100 focus:outline-none focus:border-indigo-400/70"
              />
              <button type="button" onClick={save} disabled={!naming.trim()} className="h-[26px] px-2.5 rounded-[3px] bg-indigo-500 hover:bg-indigo-400 text-white text-[11px] cursor-default disabled:opacity-40">
                Save
              </button>
              <button type="button" onClick={() => setNaming(null)} className="h-[26px] px-2 rounded-[3px] text-slate-400 hover:text-slate-200 text-[11px] cursor-default">
                Cancel
              </button>
            </div>
          )}
          <p className="ve-small text-[11px] text-slate-500 leading-snug">{`On ${where}.`}</p>
        </div>
      )}
    </>
  );
};

/** A caption style's tune, and the style with a tune put back. */
export const captionTune = (s: { motionSpeed: number; motionOut: MotionOut; motionOutMs: number; motionStepMs?: number; motionOrder?: MotionOrder; motionEaseIn?: Bezier; motionEaseOut?: Bezier }): MotionTune => ({
  ...(s.motionSpeed !== 1 ? { speed: s.motionSpeed } : {}),
  ...(s.motionOut !== 'preset' ? { out: s.motionOut } : {}),
  ...(s.motionOutMs !== 250 ? { outMs: s.motionOutMs } : {}),
  ...(s.motionStepMs !== undefined ? { stepMs: s.motionStepMs } : {}),
  ...(s.motionOrder ? { order: s.motionOrder } : {}),
  ...(s.motionEaseIn ? { easeIn: s.motionEaseIn } : {}),
  ...(s.motionEaseOut ? { easeOut: s.motionEaseOut } : {}),
});
export const withCaptionTune = <T extends object>(style: T, tune: MotionTune): T => {
  const next = {
    ...style,
    motionSpeed: tune.speed ?? 1,
    motionOut: tune.out ?? 'preset',
    motionOutMs: tune.outMs ?? 250,
    motionStepMs: tune.stepMs,
    motionOrder: tune.order,
    motionEaseIn: tune.easeIn,
    motionEaseOut: tune.easeOut,
  } as Record<string, unknown>;
  for (const k of ['motionStepMs', 'motionOrder', 'motionEaseIn', 'motionEaseOut']) if (next[k] === undefined) delete next[k];
  return next as T;
};

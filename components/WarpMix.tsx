import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pipette, RotateCcw } from 'lucide-react';
import { fromNet, KNOTS, knotId, knotNear, MIDDLE, MONO_ROW, PLAIN_MIX, placeOf, pullKnot, restOf, RINGS, SPOKES, toNet, type ColourMix, type ColourWarp } from '../services/colourWarp';
import { runGrade } from '../services/gradeBake';
import { gradeMath, normalizeGrade, type LookGrade } from '../services/videoLooks';
import { InspectorRange, InspectorToggle, Segmented } from './InspectorCard';
import type { PickColour } from './PictureTools';
import { Knob } from './Knob';
import { useKeptChoice } from './useKeptFlag';

/*
 * The RGB Mixer and the Color Warper (services/colourWarp.ts), beside the
 * wheels: two more ways to change the same grade.
 */

/** The picture whose colours lie under the net: a small still, or its pixels read when the net is opened; and what brings them to where the grade starts. */
export interface ColoursUnder {
  still?: string | null;
  read?: { key: string; pixels: () => Promise<Uint8ClampedArray> };
  into?: (buf: Float32Array) => void;
}

const CHANNELS = ['Red', 'Green', 'Blue'] as const;
const DOTS = ['#e4574f', '#4fb865', '#5b86ee'];

export const MixerPanel: React.FC<{ mix: ColourMix | undefined; onChange: (mix: ColourMix | undefined) => void; wide?: boolean }> = ({ mix, onChange, wide = false }) => {
  const m = mix ?? PLAIN_MIX;
  const set = (patch: Partial<ColourMix>) => onChange({ ...m, ...patch });
  const row = (n: number, i: number, v: number) => {
    const rows = [...m.rows] as ColourMix['rows'];
    rows[n * 3 + i] = v;
    set({ rows });
  };
  // Black and white starts as the eye sees it, and colour as it was.
  const mono = (on: boolean) => onChange(on ? { ...PLAIN_MIX, rows: [...MONO_ROW.map((v) => Math.round(v * 100) / 100), 0, 1, 0, 0, 0, 1] as ColourMix['rows'], mono: true } : undefined);
  return (
    <div className={wide ? 'flex gap-4 pt-1' : 'flex flex-col gap-3'}>
      <div className={`flex-1 min-w-0 grid ${wide && !m.mono ? 'grid-cols-3 gap-4' : 'gap-3'}`}>
        {(m.mono ? [0] : [0, 1, 2]).map((n) => (
          <div key={n} role="group" aria-label={m.mono ? 'The grey' : `${CHANNELS[n]} out`} className="min-w-0">
            <span className="h-6 flex items-center gap-1.5 text-[11px] text-slate-200">
              {!m.mono && <span aria-hidden="true" className="w-2 h-2 rounded-full" style={{ background: DOTS[n] }} />}
              {m.mono ? 'The grey is made of' : `${CHANNELS[n]} is made of`}
            </span>
            <div className="flex flex-col gap-2">
              {CHANNELS.map((c, i) => (
                <Knob
                  key={c}
                  label={c}
                  title={`How much of the picture's ${c.toLowerCase()} goes into ${m.mono ? 'the grey' : CHANNELS[n].toLowerCase()} · double-click for none`}
                  name={`${c} in ${m.mono ? 'grey' : CHANNELS[n].toLowerCase()}`}
                  value={m.rows[n * 3 + i]}
                  min={-2}
                  max={2}
                  none={m.mono ? Math.round(MONO_ROW[i] * 100) / 100 : PLAIN_MIX.rows[n * 3 + i]}
                  onChange={(v) => row(n, i, v)}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className={`shrink-0 flex flex-col gap-2 text-[11px] text-slate-300 ${wide ? 'w-[136px] pt-1' : ''}`}>
        <span className="flex items-center justify-between gap-2" title="One grey picture out of the three">
          Black and white <InspectorToggle label="Black and white" on={Boolean(m.mono)} onChange={mono} />
        </span>
        {!m.mono && (
          <span className="flex items-center justify-between gap-2" title="Every colour is as light as it was, whatever it is made of">
            Keep brightness <InspectorToggle label="Keep brightness" on={Boolean(m.keepLight)} onChange={(on) => set({ keepLight: on || undefined })} />
          </span>
        )}
      </div>
    </div>
  );
};

/** How large the net is drawn; the wheel ends a little inside. */
const VIEW = 1.12;
const NET = 260;
const css = (r: number, g: number, b: number) => `rgb(${[r, g, b].map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)).join(' ')})`;
/** The colour at a place on the net, in a middle light. */
const colourAt = (x: number, y: number, light = 0.5) => {
  const [r, g, b] = fromNet(light, x, y);
  const over = Math.max(1, (Math.max(r, g, b) - light) / (1 - light), (light - Math.min(r, g, b)) / light);
  return css(light + (r - light) / over, light + (g - light) / over, light + (b - light) / over);
};
let disc: HTMLCanvasElement | null = null;
/** The wheel of colours, dim, under the net. */
const wheelDisc = () => {
  if (disc) return disc;
  disc = document.createElement('canvas');
  disc.width = disc.height = NET;
  const ctx = disc.getContext('2d')!;
  const img = ctx.createImageData(NET, NET);
  for (let j = 0; j < NET; j++)
    for (let i = 0; i < NET; i++) {
      const x = ((i + 0.5) / NET - 0.5) * 2 * VIEW;
      const y = (0.5 - (j + 0.5) / NET) * 2 * VIEW;
      const far = Math.hypot(x, y);
      if (far > 1.01) continue;
      const [r, g, b] = fromNet(0.5, x, y).map((v) => Math.min(1, Math.max(0, v)));
      img.data.set([r * 255, g * 255, b * 255, 74 * Math.min(1, (1.01 - far) * 90)], (j * NET + i) * 4);
    }
  ctx.putImageData(img, 0, 0);
  return disc;
};

/** About 3,000 of a picture's pixels, 0 to 1. */
const few = (px: Uint8ClampedArray): Float32Array => {
  const n = Math.min(px.length / 4, 2880);
  const step = px.length / 4 / n;
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) out[i * 3 + k] = px[Math.floor(i * step) * 4 + k] / 255;
  return out;
};
const under = (still: string): Promise<Float32Array | null> =>
  new Promise((done) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = 72;
      c.height = 40;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0, 72, 40);
      done(few(ctx.getImageData(0, 0, 72, 40).data));
    };
    img.onerror = () => done(null);
    img.src = still;
  });

type Pull = 'knot' | 'spoke';

export const WarperPanel: React.FC<{
  grade: LookGrade;
  onChange: (warp: ColourWarp | undefined) => void;
  colours?: ColoursUnder;
  /** A click on the picture, for the colour the grade gets there. */
  pickInput?: PickColour;
  picking?: boolean;
  wide?: boolean;
}> = ({ grade, onChange, colours, pickInput, picking, wide = false }) => {
  const warp = grade.warp;
  const [knot, setKnot] = useState<string>(knotId(0, 1));
  const [pull, setPull] = useKeptChoice<Pull>('dhvani.videoEdit.warpPull', ['knot', 'spoke']);
  const canvas = useRef<HTMLCanvasElement>(null);
  const net = useRef<HTMLDivElement>(null);
  const [pixels, setPixels] = useState<Float32Array | null>(null);
  const read = colours?.read;
  useEffect(() => {
    let left = false;
    const got = (px: Float32Array | null) => !left && setPixels(px);
    if (read) void read.pixels().then((px) => got(few(px)), () => got(null));
    else if (colours?.still) void under(colours.still).then(got);
    else setPixels(null);
    return () => {
      left = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colours?.still, read?.key]);
  const into = colours?.into;
  // The picture's own colours, where the net has brought them.
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, NET, NET);
    ctx.drawImage(wheelDisc(), 0, 0);
    if (!pixels) return;
    const buf = pixels.slice();
    into?.(buf);
    const g = normalizeGrade(grade);
    runGrade(g, gradeMath(g), buf);
    ctx.globalAlpha = 0.55;
    for (let i = 0; i < buf.length; i += 3) {
      const [, x, y] = toNet(buf[i], buf[i + 1], buf[i + 2]);
      ctx.fillStyle = css(buf[i] * 0.75 + 0.25, buf[i + 1] * 0.75 + 0.25, buf[i + 2] * 0.75 + 0.25);
      ctx.fillRect((x / VIEW / 2 + 0.5) * NET - 0.8, (0.5 - y / VIEW / 2) * NET - 0.8, 1.6, 1.6);
    }
    ctx.globalAlpha = 1;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pixels, grade]);

  const latest = useRef(warp);
  latest.current = warp;
  const [spoke, ring] = knot === MIDDLE ? [null, null] : knot.split('.').map(Number);
  /** The knot put at a place; or its whole colour, weak to strong, turned and stretched as much. */
  const moveTo = (at: [number, number], whole: boolean, id = knot) => {
    const one = pullKnot(latest.current, id, { at });
    if (!whole || id === MIDDLE) return onChange(one);
    const [s] = id.split('.').map(Number);
    const [rx, ry] = restOf(id);
    const turn = Math.atan2(at[1], at[0]) - Math.atan2(ry, rx);
    const by = Math.hypot(...at) / Math.hypot(rx, ry);
    const [c, z] = [Math.cos(turn) * by, Math.sin(turn) * by];
    let next = latest.current;
    for (let n = 0; n < RINGS.length; n++) {
      const [x, y] = restOf(knotId(s, n));
      next = pullKnot(next, knotId(s, n), { at: [c * x - z * y, z * x + c * y] });
    }
    onChange(next);
  };
  const lighten = (light: number) => {
    if (pull === 'knot' || spoke === null) return onChange(pullKnot(latest.current, knot, { light }));
    let next = latest.current;
    for (let n = 0; n < RINGS.length; n++) next = pullKnot(next, knotId(spoke, n), { light });
    onChange(next);
  };
  const place = (e: { clientX: number; clientY: number }): [number, number] => {
    const box = net.current!.getBoundingClientRect();
    return [((e.clientX - box.left) / box.width - 0.5) * 2 * VIEW, (0.5 - (e.clientY - box.top) / box.height) * 2 * VIEW];
  };
  const drag = useRef<{ id: string; off: [number, number]; x: number; y: number; moved: boolean } | null>(null);

  const places = useMemo(() => new Map(KNOTS.map((id) => [id, placeOf(warp, id)])), [warp]);
  const [px, py] = places.get(knot)!;
  const [rx, ry] = restOf(knot);
  const far = Math.hypot(px, py);
  const restFar = Math.hypot(rx, ry);
  const angle = (x: number, y: number) => (Math.atan2(y, x) * 180) / Math.PI;
  const turned = knot === MIDDLE || far < 0.001 ? 0 : Math.round(((angle(px, py) - angle(rx, ry) + 540) % 360) - 180);
  const light = warp?.[knot]?.light ?? 0;
  const at = (id: string) => {
    const [x, y] = places.get(id)!;
    return `${x.toFixed(3)},${(-y).toFixed(3)}`;
  };
  const inSpoke = (id: string) => pull === 'spoke' && spoke !== null && id.startsWith(`${spoke}.`);
  const reset = () => {
    if (!warp) return;
    const next = { ...warp };
    for (const id of KNOTS) if (id === knot || inSpoke(id)) delete next[id];
    onChange(Object.keys(next).length ? next : undefined);
  };
  const touched = Boolean(warp?.[knot]) || KNOTS.some((id) => inSpoke(id) && warp?.[id]);
  const signed = (v: number, unit: string) => (v === 0 ? '0' : `${v > 0 ? '+' : ''}${v}${unit}`);

  return (
    <div className={wide ? 'flex-1 min-h-0 flex gap-4 pb-2' : 'flex flex-col gap-2'}>
      <div
        ref={net}
        data-own-arrows=""
        role="group"
        tabIndex={0}
        aria-label="Color Warper net"
        title="Drag a knot: the colours round it go with it · Shift takes the whole colour · double-click puts it back"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.focus();
          const [x, y] = place(e);
          let best = MIDDLE;
          let least = Infinity;
          for (const [id, [kx, ky]] of places) {
            const d = Math.hypot(kx - x, ky - y);
            if (d < least) [best, least] = [id, d];
          }
          setKnot(best);
          if (least > 0.12) return;
          const [kx, ky] = places.get(best)!;
          drag.current = { id: best, off: [kx - x, ky - y], x: e.clientX, y: e.clientY, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3) return;
          d.moved = true;
          const [x, y] = place(e);
          moveTo([x + d.off[0], y + d.off[1]], e.shiftKey !== (pull === 'spoke'), d.id);
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onDoubleClick={reset}
        onKeyDown={(e) => {
          const step = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, 0.02], ArrowDown: [0, -0.02] }[e.key];
          if (!step) return;
          e.preventDefault();
          e.stopPropagation();
          moveTo([px + step[0], py + step[1]], pull === 'spoke');
        }}
        className={`relative aspect-square touch-none cursor-crosshair rounded-md bg-[#0c0d0f] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${wide ? 'h-full shrink-0' : 'w-full max-w-[260px] self-center'}`}
      >
        <canvas ref={canvas} width={NET} height={NET} aria-hidden="true" className="absolute inset-0 w-full h-full" />
        <svg viewBox={`${-VIEW} ${-VIEW} ${VIEW * 2} ${VIEW * 2}`} aria-hidden="true" className="absolute inset-0 w-full h-full">
          {RINGS.map((_r, n) => (
            <polygon key={n} points={Array.from({ length: SPOKES }, (_, s) => at(knotId(s, n))).join(' ')} fill="none" stroke="#fff" strokeOpacity={0.3} strokeWidth={0.008} />
          ))}
          {Array.from({ length: SPOKES }, (_, s) => (
            // The first is where skin of any shade lies.
            <polyline key={s} points={[MIDDLE, ...RINGS.map((_r, n) => knotId(s, n))].map(at).join(' ')} fill="none" stroke={s === 0 ? '#fbbf24' : '#fff'} strokeOpacity={s === 0 ? 0.6 : 0.3} strokeWidth={0.008} />
          ))}
          {KNOTS.map((id) => {
            const [x, y] = places.get(id)!;
            const on = id === knot || inSpoke(id);
            return <circle key={id} data-knot={id} cx={x} cy={-y} r={on ? 0.045 : warp?.[id] ? 0.034 : 0.024} fill={on || warp?.[id] ? colourAt(x, y, 0.62) : '#1b1d21'} stroke="#fff" strokeOpacity={on ? 1 : 0.7} strokeWidth={on ? 0.018 : 0.01} />;
          })}
        </svg>
      </div>
      <div className={`min-w-0 flex flex-col ${wide ? 'flex-1' : ''}`}>
        <div className="h-7 flex items-center gap-2 text-[11px] text-slate-300">
          <span aria-hidden="true" className="w-4 h-4 rounded-[3px] border border-black" style={{ background: colourAt(rx, ry) }} />
          <span aria-hidden="true" className="text-slate-500">to</span>
          <span aria-hidden="true" className="w-4 h-4 rounded-[3px] border border-black" style={{ background: colourAt(px, py, 0.5 * 2 ** (light * 0.8)) }} />
          <span className="flex-1 truncate">{knot === MIDDLE ? 'Greys' : spoke === 0 ? 'Skin' : ['Weak', 'Soft', 'Strong', 'Strongest'][ring!]}</span>
          <button type="button" onClick={reset} disabled={!touched} title="Put it back where it was" aria-label="Reset the picked knot" className="w-6 h-6 rounded grid place-items-center text-slate-400 hover:text-white disabled:opacity-30 cursor-default">
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
        {knot !== MIDDLE && (
          <>
            <InspectorRange
              label="Hue"
              value={turned}
              min={-180}
              max={180}
              step={1}
              shown={signed(turned, '°')}
              onChange={(v) => {
                const a = ((angle(rx, ry) + v) * Math.PI) / 180;
                moveTo([Math.cos(a) * far, Math.sin(a) * far], pull === 'spoke');
              }}
              def={0}
            />
            <InspectorRange
              label="Saturation"
              value={Math.round((far / restFar) * 100)}
              min={0}
              max={Math.round(100 / restFar)}
              step={1}
              shown={`${Math.round((far / restFar) * 100)} %`}
              onChange={(v) => {
                const a = far < 0.001 ? Math.atan2(ry, rx) : Math.atan2(py, px);
                // Never quite grey: it would forget which colour it was.
                const d = Math.max(0.002, (v / 100) * restFar);
                moveTo([Math.cos(a) * d, Math.sin(a) * d], pull === 'spoke');
              }}
              def={100}
            />
          </>
        )}
        <InspectorRange label="Light" value={light} min={-1} max={1} step={0.01} shown={signed(Math.round(light * 100), ' %')} onChange={lighten} def={0} />
        <div className="flex items-center gap-2 pt-1.5 flex-wrap">
          <Segmented<Pull> label="A drag moves" value={pull} options={[['knot', 'One knot'], ['spoke', 'Whole colour']]} onChange={setPull} />
          {pickInput && (
            <button
              type="button"
              aria-pressed={picking}
              onClick={() =>
                pickInput((rgb) => {
                  const g = { ...normalizeGrade(grade), warp: undefined };
                  const buf = Float32Array.from(rgb);
                  runGrade(g, gradeMath(g), buf);
                  setKnot(knotNear(buf[0], buf[1], buf[2]));
                })
              }
              title="Click it, then a colour on the picture: the knot nearest to it is picked"
              className={`h-6 px-2 rounded-md text-[11px] flex items-center gap-1.5 whitespace-nowrap cursor-default ${picking ? 'bg-indigo-500 text-white' : 'bg-slate-800 text-slate-200 hover:bg-slate-700'}`}
            >
              <Pipette className="w-3.5 h-3.5" /> {picking ? 'Click the picture' : 'Pick on the picture'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

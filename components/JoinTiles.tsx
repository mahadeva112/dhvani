import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LibraryTile } from './LibraryTile';
import { ColorPicker } from './ColorPicker';
import { InspectorRange, InspectorRow, InspectorToggle } from './InspectorCard';
import { startCardDrag } from './LibraryMarks';
import { drawJoin, READY_JOINS, type Join } from '../services/joins';
import { transitionsNow } from '../services/effectStore';
import { makeCanvas } from '../services/comp/canvas';
import type { MadeEffect } from '../services/comp/made';

/*
 * Transitions of both pictures (services/joins.ts) by hand: their cards, each
 * playing itself under the pointer, and the settings of one that is on a cut.
 */

/** One by its id: Dhvani's own, or one an AI app made. */
export const joinById = (id: string): MadeEffect | undefined => [...READY_JOINS, ...transitionsNow()].find((m) => m.id === id);

const [W, H] = [192, 108];
/** The two pictures of a card: one shot, then another. */
const shot = (after: boolean) => {
  const pic = makeCanvas(W, H);
  if (!pic) return null;
  const { ctx } = pic;
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, after ? '#123b3a' : '#2b2a63');
  sky.addColorStop(1, after ? '#2fb8a0' : '#8a7bf0');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = after ? '#d9fff2' : '#ffd9a0';
  ctx.beginPath();
  ctx.arc(after ? 60 : 136, after ? 38 : 34, 13, 0, 7);
  ctx.fill();
  for (const [x, y, r, c] of (after ? [[30, 130, 62, '#0d5a50'], [140, 128, 58, '#0a453e']] : [[50, 132, 60, '#3a3687'], [160, 126, 52, '#2c2970']]) as [number, number, number, string][]) {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.fill();
  }
  return pic.canvas as CanvasImageSource;
};
let shots: [CanvasImageSource, CanvasImageSource] | null = null;
const shotsNow = () => {
  if (!shots) {
    const [a, b] = [shot(false), shot(true)];
    if (a && b) shots = [a, b];
  }
  return shots;
};

/** A card's picture: the transition halfway, or playing over and over while `playing`. */
export const JoinThumb: React.FC<{ made: MadeEffect; playing: boolean }> = ({ made, playing }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const join = useMemo<Join>(() => ({ made }), [made]);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    const two = shotsNow();
    if (!canvas || !ctx || !two) return;
    const draw = (progress: number) => {
      const after = progress >= 0.5;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(two[after ? 1 : 0], 0, 0, W, H);
      drawJoin({ canvas, ctx }, two[after ? 0 : 1], join, { progress, after, time: progress });
    };
    let frame = 0;
    if (!playing) {
      frame = requestAnimationFrame(() => draw(0.45));
      return () => cancelAnimationFrame(frame);
    }
    const began = performance.now();
    const tick = (now: number) => {
      // A moment on each picture, then across.
      draw(Math.min(1, Math.max(0, (((now - began) / 1000) % 1.9) - 0.25) / 1.1));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [join, playing]);
  return <canvas ref={ref} width={W} height={H} className="absolute inset-0 w-full h-full" />;
};

export const JoinTile: React.FC<{ made: MadeEffect; onClick: (every: boolean) => void; onPoint?: (on: boolean) => void }> = ({ made, onClick, onPoint }) => {
  const [over, setOver] = useState(false);
  const point = (on: boolean) => {
    setOver(on);
    onPoint?.(on);
  };
  return (
    <LibraryTile
      label={made.name}
      thumb={<JoinThumb made={made} playing={over} />}
      onClick={(e) => {
        onPoint?.(false);
        onClick(e.shiftKey);
      }}
      title={`${made.name}${made.about ? `: ${made.about}` : ''} · Shift + click: on every V1 cut`}
      data-lib-card={`join:${made.id}`}
      draggable
      onDragStart={(e) => startCardDrag(e, `join:${made.id}`)}
      onPointerEnter={() => point(true)}
      onPointerLeave={() => point(false)}
    />
  );
};

/** What can be set on one, as Inspector rows. */
export const JoinSettings: React.FC<{ join: Join; onChange: (join: Join) => void }> = ({ join, onChange }) => {
  const set = (name: string, value: number | string | boolean | number[]) => onChange({ ...join, p: { ...join.p, [name]: value } as Join['p'] });
  return (
    <>
      {Object.entries(join.made.settings).map(([name, s]) => {
        const label = s.label || name[0].toUpperCase() + name.slice(1).replace(/([A-Z])/g, ' $1').toLowerCase();
        const now = (join.p?.[name] ?? s.def) as never;
        if (s.kind === 'color')
          return (
            <InspectorRow key={name} label={label}>
              <ColorPicker value={String(now)} onChange={(hex) => set(name, hex)} label={label} />
            </InspectorRow>
          );
        if (s.kind === 'switch')
          return (
            <InspectorRow key={name} label={label}>
              <InspectorToggle on={Boolean(now)} onChange={(on) => set(name, on)} label={label} />
            </InspectorRow>
          );
        if (s.kind === 'point') {
          const at = (Array.isArray(now) ? now : [0.5, 0.5]) as number[];
          const def = (Array.isArray(s.def) ? s.def : [0.5, 0.5]) as number[];
          return (['across', 'down'] as const).map((side, k) => (
            <InspectorRange key={name + side} label={`${label}, ${side}`} value={at[k]} min={0} max={1} step={0.01} def={def[k]} shown={`${Math.round(at[k] * 100)} %`} onChange={(v) => set(name, k ? [at[0], v] : [v, at[1]])} />
          ));
        }
        const value = Number(now);
        const min = s.min ?? Math.min(0, value);
        const max = s.max ?? Math.max(1, Math.abs(Number(s.def)) * 3);
        return <InspectorRange key={name} label={label} value={value} min={min} max={max} step={(max - min) / 100 >= 0.5 ? 1 : 0.01} def={Number(s.def)} shown={String(Number(value.toFixed(2)))} onChange={(v) => set(name, v)} />;
      })}
    </>
  );
};

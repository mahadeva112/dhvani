import React from 'react';
import { blurFrames, chromaMatrix, chromaSvgValues, glitchAt } from '../server/lib/clipFx.js';
import type { InsertLayer } from '../services/videoEdit';
import { LookFilters } from './LookPanels';

/**
 * A clip's effects in the preview, as SVG filters on its picture: green
 * screen (the same colour matrix the MP4's geq runs), glitch bursts (red and
 * blue split sideways, with grain) and motion blur (a blur along the way its
 * keyframes move it). `fxFilter` updates them for a moment and gives the CSS
 * filter that draws them.
 */
/** What of a layer these filters draw: a clip's, or a stretch of V1's (services/v1Fx.ts). */
export type FxLayer = Pick<InsertLayer, 'chroma' | 'glitch' | 'glitchAmount' | 'motionBlur' | 'look' | 'start'>;
export const hasFx = (layer: Omit<FxLayer, 'start'>) => Boolean(layer.chroma || layer.glitch?.length || layer.motionBlur || layer.look);

const channel = (keep: 0 | 1 | 2) => [0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => (r === keep && c === keep ? 1 : 0)).concat(0).join(' ')).join('  ') + '  0 0 0 1 0';

export const ClipFxSvg: React.FC<{ id: string; layer: FxLayer; svgRef: React.RefObject<SVGSVGElement | null>; /** The clip's own shape, wide over tall. */ aspect?: number }> = ({ id, layer, svgRef, aspect }) => {
  if (!hasFx(layer)) return null;
  return (
    <>
    {layer.look && <LookFilters defs={[{ id: `${id}-look`, math: layer.look }]} aspect={aspect} />}
    <svg ref={svgRef} width="0" height="0" aria-hidden="true" style={{ position: 'absolute', width: 0, height: 0 }}>
      <defs>
        {layer.chroma && (
          <filter id={`${id}-key`} colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%">
            <feColorMatrix type="matrix" values={chromaSvgValues(chromaMatrix(layer.chroma))} />
          </filter>
        )}
        {layer.glitch?.length ? (
          <filter id={`${id}-glitch`} colorInterpolationFilters="sRGB" x="-5%" y="0" width="110%" height="100%">
            <feColorMatrix in="SourceGraphic" type="matrix" values={channel(0)} result="r" />
            <feOffset in="r" dx="0" data-fx="red" result="ro" />
            <feColorMatrix in="SourceGraphic" type="matrix" values={channel(1)} result="g" />
            <feColorMatrix in="SourceGraphic" type="matrix" values={channel(2)} result="b" />
            <feOffset in="b" dx="0" data-fx="blue" result="bo" />
            <feBlend in="ro" in2="g" mode="screen" result="rg" />
            <feBlend in="rg" in2="bo" mode="screen" result="split" />
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="1" seed="1" data-fx="grain" result="n" />
            <feColorMatrix in="n" type="saturate" values="0" result="ng" />
            <feComposite in="split" in2="ng" operator="arithmetic" k1="0" k2="1" k3="0.18" k4="-0.06" data-fx="mix" />
          </filter>
        ) : null}
        {layer.motionBlur ? (
          <filter id={`${id}-blur`} x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="0 0" data-fx="blur" />
          </filter>
        ) : null}
      </defs>
    </svg>
    </>
  );
};

/**
 * The CSS filter for the layer `t` seconds on the timeline: its key always, a
 * glitch while a burst is on (its split `frameWidth` × shift pixels, over its
 * `zoom`), and motion blur by how far its keyframes move it this frame
 * (`move`: frame pixels across and down in one frame).
 */
export const fxFilter = (svg: SVGSVGElement | null, id: string, layer: FxLayer, t: number, frameWidth: number, zoom: number, move: { x: number; y: number }): string => {
  if (!svg || !hasFx(layer)) return '';
  const out: string[] = [];
  if (layer.chroma) out.push(`url(#${id}-key)`);
  if (layer.look) out.push(`url(#${id}-look)`);
  const burst = layer.glitch?.length ? glitchAt(layer.glitch, t - layer.start) : null;
  if (burst) {
    const px = (burst.shift * frameWidth) / Math.max(0.05, zoom);
    svg.querySelector('[data-fx="red"]')?.setAttribute('dx', px.toFixed(1));
    svg.querySelector('[data-fx="blue"]')?.setAttribute('dx', (-px).toFixed(1));
    svg.querySelector('[data-fx="grain"]')?.setAttribute('seed', String(Math.floor(t * 30) % 997));
    out.push(`url(#${id}-glitch)`, `brightness(${(1 + 0.06 * (layer.glitchAmount ?? 0.5)).toFixed(3)})`);
  }
  const frames = blurFrames(layer.motionBlur);
  if (frames > 1) {
    const sx = (Math.abs(move.x) * (frames - 1)) / 2 / Math.max(0.05, zoom);
    const sy = (Math.abs(move.y) * (frames - 1)) / 2 / Math.max(0.05, zoom);
    if (sx > 0.3 || sy > 0.3) {
      svg.querySelector('[data-fx="blur"]')?.setAttribute('stdDeviation', `${sx.toFixed(1)} ${sy.toFixed(1)}`);
      out.push(`url(#${id}-blur)`);
    }
  }
  return out.join(' ');
};

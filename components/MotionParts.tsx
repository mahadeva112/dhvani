import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { normalizeComp, type Comp, type EffectType, type Layer } from '../services/comp/model.ts';
import { renderComp } from '../services/comp/render.ts';
import { emitterPreset } from '../services/comp/dynamics.ts';
import type { MadeEffect } from '../services/comp/made.ts';

/*
 * Motion's own small parts: names a person reads for what the comp calls
 * gaussianBlur or transform.position, the Library's cards drawn by the same
 * engine the picture is, and the Inspector's sections.
 */

const SAID: Record<string, string> = {
  chars: 'Letters', charsNoSpaces: 'Letters, no spaces', all: 'All of it', alphaInv: 'Alpha, inverted', lumaInv: 'Luma, inverted',
  threeD: '3D', cw: 'Clockwise', ccw: 'Anticlockwise', hueSaturation: 'Hue and saturation', brightnessContrast: 'Brightness and contrast',
  wigglesPerSecond: 'Wiggles a second', maxAmount: 'Most', minAmount: 'Least', fps: 'Frames a second', precomp: 'Nested', null: 'Null',
  tl: 'Top left', tr: 'Top right', br: 'Bottom right', bl: 'Bottom left', poi: 'Point of interest', dof: 'Depth of field', rotation: 'Rotation',
  studio: 'Studio', soft: 'Soft', chamfer: 'Straight cut', brushed: 'Brushed metal', plain: 'Plain',
  rotationX: 'X rotation', rotationY: 'Y rotation', in: 'Whole picture', easyEase: 'Easy ease',
};

/** "gaussianBlur" as "Gaussian blur". */
export const nice = (name: string): string => {
  if (Object.prototype.hasOwnProperty.call(SAID, name)) return SAID[name];
  const words = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** An effect as the lists name it: its own name, or its kind; the ones the Color page made say so. */
export const effectName = (e: { type: string; name?: string }): string => (e.name?.startsWith('Grade · ') ? `Color · ${nice(e.type)}` : e.name || nice(e.type));

/** A keyed setting's place in its layer as words: "effects.0.p.radius" is "Glow · Radius". */
export const nicePath = (path: string, layer?: Layer | null): string => {
  const p = path.split('.');
  const last = nice(/^\d+$/.test(p[p.length - 1]) ? p.slice(-2).join(' ') : p[p.length - 1]);
  if (p[0] === 'effects') {
    const effect = layer?.effects?.[Number(p[1])];
    return `${effect ? effectName(effect) : `Effect ${Number(p[1]) + 1}`} · ${last}`;
  }
  if (p[0] === 'masks') return `Mask ${Number(p[1]) + 1} · ${last}`;
  if (p[0] === 'text' && p[1] === 'animators') return `Animator ${Number(p[2]) + 1} · ${last}`;
  if (p[0] === 'pin') return `Pin · ${last}`;
  return last;
};

/** A setting's slider: from, to and its step. The box beside it takes any number. */
const RANGES: Record<string, [number, number, number]> = {
  opacity: [0, 100, 1], rotation: [-180, 180, 1], rotationX: [-180, 180, 1], rotationY: [-180, 180, 1], skew: [-80, 80, 1], skewAxis: [-180, 180, 1],
  extrusion: [0, 300, 1], lighting: [0, 100, 1], spotAngle: [1, 179, 1], bevel: [0, 40, 0.5], metallic: [0, 100, 1], roughness: [0, 100, 1], reflection: [0, 100, 1], gloss: [0, 100, 1], castShadow: [0, 100, 1],
  strokeWidth: [0, 60, 0.5], tracking: [-200, 1000, 5], leading: [0, 500, 1],
  surfaceScale: [10, 400, 5], fillLight: [0, 200, 1], rimLight: [0, 200, 1], floorShadow: [0, 100, 1], floorReflection: [0, 100, 1],
  start: [0, 100, 1], end: [0, 100, 1], offset: [-100, 100, 1], amount: [0, 100, 1], easeHigh: [-100, 100, 1], easeLow: [-100, 100, 1], maxAmount: [-100, 100, 1], minAmount: [-100, 100, 1], wigglesPerSecond: [0, 20, 0.1], correlation: [0, 100, 1], characterOffset: [-26, 26, 1],
  feather: [0, 200, 1], expansion: [-100, 100, 1], radius: [0, 300, 1],
  bounce: [0, 100, 1], rate: [0, 400, 1], life: [0.1, 10, 0.1], speed: [0, 2000, 10], gravity: [-2000, 2000, 10], drag: [0, 10, 0.1], wind: [-1000, 1000, 10], floor: [0, 1080, 1], turbulence: [0, 500, 5], spread: [0, 360, 1],
  orbit: [-180, 180, 1], elevation: [-90, 90, 1], aperture: [0, 200, 1],
  blurriness: [0, 100, 0.5], direction: [-180, 180, 1], angle: [-180, 180, 1], startAngle: [-180, 180, 1], length: [0, 300, 1], intensity: [0, 5, 0.05], threshold: [0, 100, 1], distance: [0, 200, 1], softness: [0, 100, 1],
  lift: [-100, 100, 1], gamma: [-100, 100, 1], gain: [-100, 100, 1], temperature: [-100, 100, 1], tint: [-100, 100, 1], shadows: [-100, 100, 1], highlights: [-100, 100, 1], vibrance: [-100, 100, 1],
  brightness: [-100, 100, 1], contrast: [-100, 100, 1], hue: [-180, 180, 1], saturation: [-100, 100, 1], lightness: [-100, 100, 1],
  blend: [0, 100, 1], complexity: [1, 10, 1], evolution: [0, 360, 1], completion: [0, 100, 1], width: [1, 200, 1], horizontal: [1, 100, 1], vertical: [1, 100, 1],
  time: [-1, 0, 0.01], count: [1, 20, 1], startIntensity: [0, 1, 0.01], decay: [0, 1, 0.01], fps: [1, 60, 1],
};
/** Names that mean something else on one kind of thing. */
const OWN_RANGES: Record<string, [number, number, number]> = {
  'text.size': [1, 500, 1], 'particles.size': [1, 200, 1], 'stroke.size': [0, 60, 0.5], 'turbulentDisplace.size': [1, 400, 1], 'fractalNoise.scale': [1, 600, 1], 'fractalNoise.contrast': [0, 400, 1], 'chromaticAberration.amount': [0, 60, 0.5], 'turbulentDisplace.amount': [0, 300, 1],
};
export const rangeOf = (name: string, owner = ''): [number, number, number] | undefined => OWN_RANGES[`${owner}.${name}`] ?? RANGES[name];

/** A layer's colour on the timeline and among the nodes. */
export const layerColor = (l: Layer): string =>
  l.threeD ? '#6d5b9c' : l.text ? '#7a5a96' : l.particles ? '#2f6f86' : l.camera ? '#80602f' : l.image ? '#345c96' : l.solid ? '#3b7364' : l.type === 'shape' ? '#8a5a35' : l.precomp ? '#4c5a8c' : '#555862';

/** A 3D finish: its name, the face's colour, and the material it puts on a layer. */
export interface Finish {
  name: string;
  fill: string;
  kind: 'Metal' | 'Glass and stone' | 'Colour';
  set: Partial<Layer>;
}
const metal = (metallic: number, roughness: number, more: Partial<Layer> = {}): Partial<Layer> => ({ metallic, roughness, reflection: 50, gloss: 64, bevelStyle: 'round', ...more });
export const FINISHES: Finish[] = [
  { name: 'Solar Gold', fill: '#ffcd70', kind: 'Metal', set: metal(88, 18) },
  { name: 'Liquid Chrome', fill: '#cedde6', kind: 'Metal', set: metal(100, 7) },
  { name: 'Brushed Steel', fill: '#c9ced6', kind: 'Metal', set: metal(85, 38, { surface: 'brushed', bevelStyle: 'chamfer', reflection: 38 }) },
  { name: 'Brushed Brass', fill: '#dcae5a', kind: 'Metal', set: metal(85, 38, { surface: 'brushed', bevelStyle: 'chamfer', reflection: 38 }) },
  { name: 'Copper', fill: '#e77e41', kind: 'Metal', set: metal(86, 32) },
  { name: 'Rose Alloy', fill: '#ffc6b2', kind: 'Metal', set: metal(74, 36) },
  { name: 'Gold Glitter', fill: '#f3c34d', kind: 'Metal', set: metal(80, 18, { surface: 'glitter' }) },
  { name: 'Carbon', fill: '#596172', kind: 'Metal', set: metal(70, 60) },
  { name: 'Clear Glass', fill: '#a9dcff', kind: 'Glass and stone', set: metal(0, 5, { surface: 'glass', gloss: 90, rimLight: 35 }) },
  { name: 'Green Glass', fill: '#7fe0b2', kind: 'Glass and stone', set: metal(0, 5, { surface: 'glass', gloss: 90, rimLight: 35 }) },
  { name: 'White Marble', fill: '#f1eee8', kind: 'Glass and stone', set: metal(0, 14, { surface: 'marble', reflection: 12 }) },
  { name: 'Black Marble', fill: '#23252b', kind: 'Glass and stone', set: metal(0, 10, { surface: 'marble', reflection: 18 }) },
  { name: 'Sandstone', fill: '#bda98d', kind: 'Glass and stone', set: metal(0, 90, { surface: 'stone', reflection: 0, gloss: 5 }) },
  { name: 'Teak', fill: '#c58d50', kind: 'Glass and stone', set: metal(0, 55, { surface: 'wood', reflection: 0, gloss: 22 }) },
  { name: 'Porcelain', fill: '#faf7ec', kind: 'Colour', set: metal(10, 22, { reflection: 20 }) },
  { name: 'Neon Pulse', fill: '#ff51e3', kind: 'Colour', set: metal(28, 9, { rimLight: 70, rimColor: '#ff9df0' }) },
  { name: 'Glacial Ice', fill: '#8be9ff', kind: 'Colour', set: metal(62, 14) },
  { name: 'Violet Aura', fill: '#c482ff', kind: 'Colour', set: metal(35, 25) },
  { name: 'Ruby Red', fill: '#fb5132', kind: 'Colour', set: metal(70, 18) },
  { name: 'Deep Ocean', fill: '#439aff', kind: 'Colour', set: metal(50, 20) },
  { name: 'Emerald', fill: '#52ebb0', kind: 'Colour', set: metal(50, 32) },
];

/** What a finish sets on a layer, for a picture `w` wide; what it does not have goes back to how it starts. */
export const finishPatch = (f: Finish, w: number) => ({
  threeD: true, extrusion: w * 0.012, bevel: w * 0.0028, lighting: 95, castShadow: 40,
  surface: null, surfaceScale: null, rimLight: null, rimColor: null, sideColor: null, ...f.set,
}) as unknown as Partial<Layer>;

const sampleComp = (layer: Partial<Layer>): Comp =>
  normalizeComp({
    w: 640,
    h: 360,
    fps: 30,
    duration: 2,
    layers: [{
      id: 'sample', type: 'text',
      text: { text: 'Aa', font: 'Montserrat', weight: 800, size: 190, fill: '#ffb457', justify: 'center' },
      transform: { position: [320, 245] },
      ...layer,
    }],
  })!;

export const finishSample = (f: Finish): Comp =>
  sampleComp({
    ...(Object.fromEntries(Object.entries(finishPatch(f, 640)).filter(([, v]) => v !== null)) as Partial<Layer>),
    extrusion: 24,
    bevel: 7,
    castShadow: 0,
    text: { text: 'Aa', font: 'Montserrat', weight: 800, size: 190, fill: f.fill, justify: 'center' },
    transform: { position: [320, 245, 0], rotationY: -24 },
  });

export const lightSample = (lightType: 'directional' | 'point' | 'spot'): Comp =>
  sampleComp({
    threeD: true, extrusion: 24, bevel: 3, lighting: 100, lightType, spotAngle: 26,
    lightPosition: [lightType === 'directional' ? -420 : 320, 40, lightType === 'directional' ? -640 : -330],
    text: { text: 'Aa', font: 'Montserrat', weight: 800, size: 190, fill: '#d5d9e4', justify: 'center' },
    transform: { position: [320, 245, 0], rotationY: -24 },
  });

/** Settings that show what an effect does on a small card; added to a layer it starts at its own. */
const SHOWN: Partial<Record<EffectType, Record<string, unknown>>> = {
  directionalBlur: { direction: 90, length: 60 },
  radialBlur: { amount: 25, center: [320, 180] },
  glow: { radius: 40, intensity: 2, threshold: 0 },
  dropShadow: { color: '#8f9af5', opacity: 90, distance: 26, softness: 6 },
  fill: { color: '#e5484d' },
  tint: { black: '#1b2350', white: '#9cc4ff' },
  primaryGrade: { temperature: -90, gain: 30 },
  brightnessContrast: { brightness: 40, contrast: 30 },
  hueSaturation: { hue: 160 },
  gradientRamp: { start: [320, 90], end: [320, 270], startColor: '#8f9af5', endColor: '#5fcead' },
  linearWipe: { completion: 45, feather: 30 },
  radialWipe: { completion: 35, center: [320, 180] },
  venetianBlinds: { completion: 50, width: 34 },
  mosaic: { horizontal: 34, vertical: 19 },
  echo: { time: -0.1, count: 5, decay: 0.6 },
  chromaticAberration: { amount: 16 },
  stroke: { color: '#8f9af5', size: 12 },
};

/** An effect made by an AI app on its card: on a word, as the engine's own are. */
export const madeSample = (made: MadeEffect): Comp => sampleComp({ effects: [{ type: 'custom', name: made.name, made, p: {} }] });

export const effectSample = (type: EffectType): Comp =>
  sampleComp({
    ...(type === 'echo' || type === 'posterizeTime' ? { transform: { position: { k: [{ t: 0, v: [210, 245] }, { t: 1, v: [430, 245] }, { t: 2, v: [210, 245] }] } } } : {}),
    effects: [{ type, p: (SHOWN[type] ?? {}) as never }],
  });

export const particleSample = (kind: string): Comp =>
  normalizeComp({ w: 1920, h: 1080, fps: 30, duration: 3, layers: [{ id: 'sample', type: 'shape', particles: emitterPreset(kind as never) }] })!;

/** A Library card: what it makes, drawn by the engine; pointed at, it plays. */
export const LiveCard: React.FC<{
  label: string;
  make: () => Comp | null;
  onPick: () => void;
  title?: string;
  disabled?: boolean;
  /** The still's time, in seconds. */
  still?: number;
  /** Dragged onto a layer of the timeline: the effect it carries. */
  effect?: string;
  /** What `make` draws, when a card of the same name can come to draw another thing. */
  of?: string;
  onMenu?: (x: number, y: number) => void;
}> = ({ label, make, onPick, title, disabled, still = 0.6, effect, of, onMenu }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sample = useMemo(make, [label, of]);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx || !sample) return;
    const start = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      ctx.clearRect(0, 0, 192, 108);
      renderComp(ctx, sample, hover ? ((now - start) / 1000) % sample.duration : Math.min(still, sample.duration - 0.05), 192, 108);
      if (hover) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [sample, hover, still]);
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={disabled}
      title={title ?? label}
      draggable={Boolean(effect) && !disabled}
      onDragStart={(e) => effect && e.dataTransfer.setData('application/x-motion-effect', effect)}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      onContextMenu={
        onMenu &&
        ((e) => {
          e.preventDefault();
          onMenu(e.clientX, e.clientY);
        })
      }
      className="ms-card"
    >
      <canvas width={192} height={108} ref={canvas} aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
};

/** One section of Motion's Inspector, as Video edit's (InspectorCard): a head with its name and own buttons, rows under it. */
export const Group: React.FC<{
  id: string;
  label: string;
  right?: React.ReactNode;
  /** Its right edge: ◆ and ↺ for the whole section. */
  tail?: React.ReactNode;
  children?: React.ReactNode;
  open: Record<string, boolean>;
  setOpen: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
}> = ({ id, label, right, tail, children, open, setOpen }) => {
  const shown = open[id] !== false;
  return (
    <section className="ms-group">
      <div className="ms-group-head">
        <button type="button" aria-expanded={shown} onClick={() => setOpen((o) => ({ ...o, [id]: !shown }))}>
          <ChevronDown className={shown ? '' : '-rotate-90'} />
          <span>{label}</span>
        </button>
        {right}
        {tail}
      </div>
      {shown && children && <div className="ms-group-body">{children}</div>}
    </section>
  );
};

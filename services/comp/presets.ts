/**
 * Animation presets: a ready comp for any words (the 20 essential text
 * animations and more), built from the engine's own layers, animators and
 * expressions — every one of them editable afterwards, key by key. Presets of
 * the user's own are comps saved with their words marked.
 */
import type { Comp, Layer, PathData, TextAnimator, TextDoc } from './model.ts';
import { normalizeComp } from './model.ts';
import { EASES } from './value.ts';
import { fontCss } from './text.ts';
import { makeCanvas } from './canvas.ts';

export interface PresetOptions {
  text: string;
  /** Seconds (3 by default). */
  duration?: number;
  font?: string;
  weight?: number;
  /** Comp pixels (140 by default on 1920×1080). */
  size?: number;
  color?: string;
  /** The colour of boxes, lines and accents. */
  accent?: string;
  w?: number;
  h?: number;
  /** Fades out over its last 0.3 s. */
  fadeOut?: boolean;
}

export interface CompPreset {
  id: string;
  name: string;
  group: '3D' | 'Essential' | 'Letters' | 'Reveal' | 'Loop' | 'Glitch' | 'Titles';
  description: string;
  build: (o: Required<PresetOptions>) => Comp;
}

const PLACEHOLDER = '{{text}}';

/** How wide the words are drawn (measured when a canvas is here, else guessed). */
export const measureText = (text: string, font: string, weight: number, size: number, trackingThousandths = 0) => {
  const c = makeCanvas(4, 4);
  const n = Array.from(text).length;
  if (!c) return size * 0.62 * n + (trackingThousandths / 1000) * size * (n - 1);
  c.ctx.font = fontCss({ font, weight }, size);
  return c.ctx.measureText(text).width + (trackingThousandths / 1000) * size * (n - 1);
};

const rect = (x0: number, y0: number, x1: number, y1: number): PathData => ({ v: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], i: [[0, 0], [0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0], [0, 0]], c: true });

// Per-letter progress, as an expression selector: p goes 0→1 for each unit in turn.
type Order = 'ltr' | 'rtl' | 'center' | 'edges' | 'random';
const turnOf = (order: Order) =>
  order === 'rtl'
    ? '(textTotal - textIndex)'
    : order === 'center'
      ? 'Math.abs(textIndex - (textTotal + 1) / 2)'
      : order === 'edges'
        ? '((textTotal - 1) / 2 - Math.abs(textIndex - (textTotal + 1) / 2))'
        : order === 'random'
          ? '(Math.floor(Math.abs(Math.sin(textIndex * 12.9898) * 43758.5453) % textTotal))'
          : '(textIndex - 1)';
const CURVES: Record<string, string> = {
  linear: 'p',
  outCubic: '1 - Math.pow(1 - p, 3)',
  outQuart: '1 - Math.pow(1 - p, 4)',
  outExpo: '(p >= 1 ? 1 : 1 - Math.pow(2, -10 * p))',
  inOutCubic: '(p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2)',
  outBack: '1 + 2.70158 * Math.pow(p - 1, 3) + 1.70158 * Math.pow(p - 1, 2)',
  outElastic: '(p <= 0 ? 0 : (p >= 1 ? 1 : Math.pow(2, -10 * p) * Math.sin((p * 10 - 0.75) * 2.0944) + 1))',
  outBounce:
    '(p < 1/2.75 ? 7.5625*p*p : (p < 2/2.75 ? 7.5625*(p-1.5/2.75)*(p-1.5/2.75)+0.75 : (p < 2.5/2.75 ? 7.5625*(p-2.25/2.75)*(p-2.25/2.75)+0.9375 : 7.5625*(p-2.625/2.75)*(p-2.625/2.75)+0.984375)))',
  damped: '(1 - Math.exp(-6 * p) * Math.cos(p * 14))',
};
/**
 * An expression selector: 100 while a unit waits, falling to 0 as it lands
 * (`curve` may overshoot below 0). Starts at `at`, each unit `stagger` later,
 * each taking `dur`.
 */
const staggerParts = (at: number, staggerS: number, dur: number, curve: keyof typeof CURVES = 'outCubic', order: Order = 'ltr') => ({
  pre: `var p = clamp((time - ${at} - ${turnOf(order)} * ${staggerS}) / ${dur}, 0, 1);`,
  val: `100 * (1 - (${CURVES[curve]}))`,
});
const stagger = (...a: Parameters<typeof staggerParts>) => {
  const s = staggerParts(...a);
  return `  ${s.pre} ${s.val}`;
};

const anim = (props: TextAnimator['props'], amount: string, basedOn: 'chars' | 'charsNoSpaces' | 'words' | 'lines' = 'charsNoSpaces'): TextAnimator => ({ props, selectors: [{ type: 'expression', basedOn, amount }] });

const textLayer = (o: Required<PresetOptions>, id = 'text', extra: Partial<Layer> = {}, doc: Partial<TextDoc> = {}): Layer => ({
  id,
  name: id === 'text' ? 'Text' : id,
  type: 'text',
  transform: { position: [o.w / 2, o.h / 2 + o.size * 0.35] },
  text: { text: o.text, font: o.font, weight: o.weight, size: o.size, fill: o.color, justify: 'center', ...doc },
  ...extra,
});

const comp = (o: Required<PresetOptions>, layers: Layer[]): Comp => {
  const c: Comp = { w: o.w, h: o.h, fps: 30, duration: o.duration, layers, name: o.text };
  if (o.fadeOut)
    for (const l of c.layers)
      if (!l.parent && l.type !== 'camera' && l.type !== 'null' && l.transform?.opacity === undefined)
        l.transform = { ...l.transform, opacity: { k: [{ t: o.duration - 0.3, v: 100 }, { t: o.duration, v: 0 }] } };
  return c;
};

/** Half the words' width and height, for boxes, lines and masks round them. */
const extent = (o: Required<PresetOptions>, tracking = 0) => ({ hw: measureText(o.text, o.font, o.weight, o.size, tracking) / 2, top: -o.size * 0.78, bottom: o.size * 0.08 });

/**
 * What each ready 3D title is made of (docs: Motion's 3D text). The sizes are
 * shares of the letters' own, so a small title is as solid as a big one. Every
 * script stands the same: the engine draws a Hindi or Bangla cluster whole.
 */
const solid3D = (o: Required<PresetOptions>, material: Partial<Layer>, turn: NonNullable<Layer['transform']> = {}, doc: Partial<TextDoc> = {}, id = 'text'): Layer =>
  textLayer(o, id, {
    threeD: true, extrusion: o.size * 0.22, bevel: o.size * 0.05, bevelStyle: 'round', lighting: 100, gloss: 60, castShadow: 0, surroundings: 'studio',
    ...material,
    transform: { position: [o.w / 2, o.h / 2 + o.size * 0.35, 0], ...turn },
  }, doc);
const to = (a: number | number[], b: number | number[], seconds: number, from = 0, e = EASES.outExpo) => ({ k: [{ t: from, v: a, e }, { t: from + seconds, v: b }] }) as never;

const TITLES_3D: CompPreset[] = [
  {
    id: 'glass-title', name: 'Glass', group: '3D',
    description: 'Clear glass letters turn slowly, the video showing through them.',
    build: (o) => comp(o, [solid3D({ ...o, color: o.color === '#ffffff' ? '#a9dcff' : o.color }, { surface: 'glass', roughness: 5, reflection: 40, gloss: 90, rimLight: 40, fillLight: 35, fillColor: '#bfe4ff' },
      { rotationY: to(-46, 16, 1.6), rotationX: to(14, -4, 1.6), opacity: to(0, 100, 0.5) })]),
  },
  {
    id: 'gold-floor', name: 'Gold on a mirror', group: '3D',
    description: 'Gold letters rise from a mirror floor and settle.',
    build: (o) => comp(o, [solid3D({ ...o, color: o.color === '#ffffff' ? '#ffc861' : o.color }, { metallic: 90, reflection: 55, roughness: 14, floorShadow: 60, floorReflection: 45 },
      { rotationY: to(-60, -16, 1.5), opacity: to(0, 100, 0.4), scale: to([82, 82, 82], [100, 100, 100], 1.5) })]),
  },
  {
    id: 'marble-title', name: 'Marble', group: '3D',
    description: 'A white marble title turns into the light over its own shadow.',
    build: (o) => comp(o, [solid3D({ ...o, color: o.color === '#ffffff' ? '#f3f0ea' : o.color }, { surface: 'marble', reflection: 12, roughness: 14, floorShadow: 65, floorReflection: 18 },
      { rotationY: to(52, -18, 1.8), rotationX: to(-10, 0, 1.8), opacity: to(0, 100, 0.4) })]),
  },
  {
    id: 'wood-title', name: 'Carved wood', group: '3D',
    description: 'Warm wooden letters drop in and rock to rest.',
    build: (o) => comp(o, [solid3D({ ...o, color: o.color === '#ffffff' ? '#c58d50' : o.color }, { surface: 'wood', gloss: 22, roughness: 55, extrusion: o.size * 0.28, floorShadow: 70 },
      { position: { k: [{ t: 0, v: [o.w / 2, -o.size, 0], e: EASES.easeIn }, { t: 0.45, v: [o.w / 2, o.h / 2 + o.size * 0.35, 0] }] } as never,
        rotation: { k: [{ t: 0.45, v: 0, e: EASES.outCubic }, { t: 0.6, v: -4, e: EASES.inOutCubic }, { t: 0.85, v: 2.5, e: EASES.inOutCubic }, { t: 1.1, v: 0 }] }, rotationY: -20 })]),
  },
  {
    id: 'stone-title', name: 'Stone', group: '3D',
    description: 'Heavy stone letters push forward out of the dark.',
    build: (o) => comp(o, [solid3D({ ...o, color: o.color === '#ffffff' ? '#bda98d' : o.color }, { surface: 'stone', gloss: 5, roughness: 90, extrusion: o.size * 0.34, floorShadow: 65 },
      { position: to([o.w / 2, o.h / 2 + o.size * 0.35, o.w * 0.9], [o.w / 2, o.h / 2 + o.size * 0.35, 0], 1.6), rotationY: to(30, 14, 1.6), opacity: to(0, 100, 0.6) })]),
  },
  {
    id: 'glitter-title', name: 'Gold glitter', group: '3D',
    description: 'A festive glitter title that sparkles as it sways.',
    build: (o) => comp(o, [solid3D({ ...o, color: o.color === '#ffffff' ? '#f3c34d' : o.color }, { surface: 'glitter', metallic: 80, reflection: 45, roughness: 18, rimLight: 45, rimColor: '#fff0c2' },
      { rotationY: { k: [{ t: 0, v: -28, e: EASES.inOutCubic }, { t: o.duration / 2, v: 24, e: EASES.inOutCubic }, { t: o.duration, v: -28 }] }, scale: to([60, 60, 60], [100, 100, 100], 0.9, 0, EASES.outBack), opacity: to(0, 100, 0.3) })]),
  },
  {
    id: 'steel-sweep', name: 'Light sweep', group: '3D',
    description: 'Brushed steel in the dark, a light passing over it from left to right.',
    build: (o) => comp(o, [solid3D({ ...o, color: o.color === '#ffffff' ? '#d2d8e2' : o.color }, {
      surroundings: 'moonlight', surface: 'brushed', bevelStyle: 'chamfer', metallic: 70, reflection: 22, roughness: 30, gloss: 90, lightType: 'point',
      lightPosition: { k: [{ t: 0.2, v: [-o.w * 0.2, o.h * 0.2, -o.w * 0.3], e: EASES.inOutCubic }, { t: Math.min(2.4, o.duration), v: [o.w * 0.75, o.h * 0.2, -o.w * 0.32] }] },
      rimLight: 35, rimColor: '#7fb2ff',
    }, { rotationY: to(-14, 8, o.duration, 0, EASES.linear), opacity: to(0, 100, 0.5) })]),
  },
  {
    id: 'two-lights', name: 'Warm and cool', group: '3D',
    description: 'White letters between an orange and a blue light.',
    build: (o) => comp(o, [solid3D({ ...o, color: o.color === '#ffffff' ? '#8e929c' : o.color }, { surroundings: 'moonlight', gloss: 80, roughness: 25, reflection: 8, lightColor: '#59a0ff', lightPosition: [-o.w * 0.4, o.h * 0.1, -o.w * 0.5], fillLight: 100, fillColor: '#ff7a3c', rimLight: 40, rimColor: '#9fd0ff', floorReflection: 30 },
      { rotationY: to(40, -14, 1.7), opacity: to(0, 100, 0.4) })]),
  },
  {
    id: 'flip-letters-3d', name: 'Letters turn in', group: '3D',
    description: 'Solid letters swing round one after another.',
    build: (o) => comp(o, [solid3D(o, { metallic: 30, reflection: 25, roughness: 25, sideColor: o.accent === '#ffffff' ? '#e0632f' : o.accent, floorReflection: 25 }, { rotationY: -14 },
      { animators: [anim({ rotationY: -110, opacity: 0 }, stagger(0.05, 0.07, 0.8, 'outBack'))] })]),
  },
  {
    id: 'drop-letters-3d', name: 'Letters drop', group: '3D',
    description: 'Solid letters fall into place and bounce.',
    build: (o) => comp(o, [solid3D(o, { sideColor: o.accent === '#ffffff' ? '#3f63d8' : o.accent, gloss: 45, roughness: 30, floorShadow: 45 }, { rotationY: -18, rotationX: 4 },
      { animators: [anim({ position: [0, -o.h * 0.75, 0], rotationX: 60 }, stagger(0.05, 0.06, 0.95, 'outBounce'))] })]),
  },
  {
    id: 'fly-words-3d', name: 'Words fly in', group: '3D',
    description: 'Each word flies from behind the camera to its place.',
    build: (o) => comp(o, [solid3D({ ...o, color: o.color === '#ffffff' ? '#ffd27a' : o.color }, { metallic: 85, reflection: 50, roughness: 16 }, { rotationY: to(-12, 6, o.duration, 0, EASES.linear) },
      { anchorGrouping: 'words', animators: [anim({ position: [0, 0, -o.w * 1.1], rotationY: 70, opacity: 0 }, stagger(0.05, 0.28, 0.9, 'outExpo'), 'words')] })]),
  },
  {
    id: 'credit-3d', name: 'Name on a bar', group: '3D',
    description: 'A lower title: solid words on a coloured bar that opens under them.',
    build: (o) => {
      const e = extent(o);
      const wide = Math.min(o.w * 0.94, e.hw * 2 + o.size * 1.4);
      const bar: Layer = {
        id: 'bar', name: 'Bar', type: 'shape', threeD: true, extrusion: o.size * 0.16, bevel: o.size * 0.03, bevelStyle: 'round', lighting: 100, gloss: 40, roughness: 30, floorShadow: 40, surroundings: 'studio',
        shapes: [{ ty: 'group', items: [{ ty: 'rect', size: [wide, o.size * 1.7], roundness: o.size * 0.2 }, { ty: 'fill', color: o.accent === '#ffffff' ? '#24407e' : o.accent }] }],
        transform: { position: [o.w / 2, o.h / 2, o.size * 0.22], scale: to([0, 100, 100], [100, 100, 100], 0.8), rotationY: -12 },
      } as Layer;
      return comp(o, [solid3D(o, { extrusion: o.size * 0.14, metallic: 20, reflection: 15 }, { position: [o.w / 2, o.h / 2 + o.size * 0.35, 0], rotationY: -12, opacity: to(0, 100, 0.35, 0.45), scale: to([70, 70, 70], [100, 100, 100], 0.7, 0.45) }), bar]);
    },
  },
];

export const COMP_PRESETS: CompPreset[] = [
  ...TITLES_3D,
  {
    id: 'studio-metal',
    name: 'Studio Metal',
    group: '3D',
    description: 'A beveled metal title lit by moving studio reflections.',
    build: o => comp(o,[textLayer(o,'text',{
      threeD:true,surroundings:'studio',extrusion:o.size*.22,bevel:o.size*.042,metallic:92,reflection:55,roughness:18,lighting:100,gloss:65,castShadow:65,
      transform:{position:[o.w/2,o.h/2+o.size*.35,0],rotationX:{k:[{t:0,v:-32,e:EASES.outCubic},{t:1.5,v:12}]},
      rotationY:{k:[{t:0,v:-42,e:EASES.outCubic},{t:1.5,v:22}]}}
    })]),
  },
  {
    id: 'extruded',
    name: '3D Turn',
    group: '3D',
    description: 'A solid title turns into the light.',
    build: (o) => comp(o, [textLayer(o, 'text', {
      threeD: true, surroundings: 'studio', extrusion: o.size * 0.24, bevel: o.size * 0.03, bevelStyle: 'round', lighting: 85, gloss: 30, castShadow: 60,
      transform: { position: [o.w / 2, o.h / 2 + o.size * 0.35, 0], rotationX: -10,
        rotationY: { k: [{ t: 0, v: -70, e: EASES.outExpo }, { t: 1.2, v: 22 }] } },
    })]),
  },
  {
    id: 'accordion',
    name: 'Accordion',
    group: 'Essential',
    description: 'Letters open out from the middle, far apart, then snap together with a blur.',
    build: (o) =>
      comp(o, [
        textLayer(o, 'text', { motionBlur: true }, {
          animators: [
            { props: { tracking: 900 }, selectors: [{ type: 'range', amount: { k: [{ t: 0, v: 100, e: 'hold' }, { t: 0.95, v: 100, e: EASES.inOutExpo }, { t: 1.2, v: 0 }] } }] },
            {
              props: { opacity: 0 },
              selectors: [
                { type: 'range', start: 0, end: 100 },
                { type: 'range', mode: 'subtract', start: { k: [{ t: 0, v: 50, e: EASES.outCubic }, { t: 0.35, v: 0 }] }, end: { k: [{ t: 0, v: 50, e: EASES.outCubic }, { t: 0.35, v: 100 }] } },
              ],
            },
          ],
        }),
      ]),
  },
  {
    id: 'bounce',
    name: 'Bounce',
    group: 'Essential',
    description: 'Each letter jumps up in turn and bounces to rest.',
    build: (o) => comp(o, [textLayer(o, 'text', { motionBlur: true }, { animators: [anim({ position: [0, o.size * 1.1] }, stagger(0, 0.05, 0.7, 'damped')), anim({ opacity: 0 }, stagger(0, 0.05, 0.08, 'linear'))] })]),
  },
  {
    id: 'boxed',
    name: 'Boxed',
    group: 'Essential',
    description: 'A box opens from the middle with the word inside, then tips.',
    build: (o) => {
      const { hw, top, bottom } = extent(o);
      const padX = o.size * 0.28;
      const padY = o.size * 0.16;
      return comp(o, [
        textLayer(o, 'text', { parent: 'box', transform: { position: [0, o.size * 0.35] } }, { fill: o.color === '#ffffff' ? '#000000' : o.color }),
        {
          id: 'box',
          name: 'Box',
          type: 'shape',
          transform: {
            position: [o.w / 2, o.h / 2],
            scale: { k: [{ t: 0, v: [0, 100], e: EASES.outExpo }, { t: 0.45, v: [100, 100] }] },
            rotation: { k: [{ t: 0.9, v: 0, e: EASES.outBack }, { t: 1.3, v: -6 }] },
          },
          shapes: [{ ty: 'group', items: [{ ty: 'rect', size: [hw * 2 + padX * 2, bottom - top + padY * 2], position: [0, (top + bottom) / 2 + o.size * 0.35], roundness: 4 }, { ty: 'fill', color: o.accent }] }],
        },
      ]);
    },
  },
  {
    id: 'clock',
    name: 'Clock',
    group: 'Essential',
    description: 'A line grows, then sweeps round like a clock hand, uncovering the word.',
    build: (o) => {
      const { hw } = extent(o);
      return comp(o, [
        textLayer(o, 'text', { matte: { layer: 'sweep', mode: 'alpha' } }),
        {
          id: 'sweep',
          name: 'Sweep',
          type: 'shape',
          transform: { position: [o.w / 2, o.h / 2] },
          shapes: [{ ty: 'group', items: [{ ty: 'ellipse', size: [hw * 3, hw * 3] }, { ty: 'trim', start: 0, end: { k: [{ t: 0.45, v: 0, e: EASES.inOutCubic }, { t: 1.15, v: 100 }] }, offset: 90 }, { ty: 'stroke', color: '#ffffff', width: hw * 3, cap: 'butt' }] }],
        },
        {
          id: 'hand',
          name: 'Hand',
          type: 'shape',
          transform: {
            position: [o.w / 2, o.h / 2],
            rotation: { k: [{ t: 0.45, v: 0, e: EASES.inOutCubic }, { t: 1.15, v: 360 }] },
            opacity: { k: [{ t: 1.1, v: 100 }, { t: 1.3, v: 0 }] },
          },
          shapes: [
            {
              ty: 'group',
              items: [
                { ty: 'path', path: { v: [[-hw, 0], [hw, 0]], i: [[0, 0], [0, 0]], o: [[0, 0], [0, 0]], c: false } },
                { ty: 'trim', start: { k: [{ t: 0, v: 50, e: EASES.outExpo }, { t: 0.4, v: 0 }] }, end: { k: [{ t: 0, v: 50, e: EASES.outExpo }, { t: 0.4, v: 100 }] } },
                { ty: 'stroke', color: o.accent, width: Math.max(3, o.size * 0.03) },
              ],
            },
          ],
        },
      ]);
    },
  },
  {
    id: 'conveyor',
    name: 'Conveyor',
    group: 'Essential',
    description: 'Letters slide in from the right, last first, like goods on a belt.',
    build: (o) => comp(o, [textLayer(o, 'text', { motionBlur: true }, { animators: [anim({ position: [o.w * 0.45, 0], opacity: 0 }, stagger(0, 0.07, 0.45, 'outExpo', 'rtl'))] })]),
  },
  {
    id: 'elastic',
    name: 'Elastic',
    group: 'Essential',
    description: 'Each letter stretches up from nothing and wobbles to size.',
    build: (o) => comp(o, [textLayer(o, 'text', {}, { animators: [anim({ scale: [100, 0] }, stagger(0, 0.06, 1.0, 'outElastic')), anim({ opacity: 0 }, stagger(0, 0.06, 0.05, 'linear'))] })]),
  },
  {
    id: 'expand',
    name: 'Expand',
    group: 'Essential',
    description: 'Letters grow out of points, left to right.',
    build: (o) => comp(o, [textLayer(o, 'text', {}, { groupAlign: [0, -35], animators: [anim({ scale: [0, 0], opacity: 0 }, stagger(0, 0.06, 0.5, 'outBack'))] })]),
  },
  {
    id: 'flicker',
    name: 'Flicker',
    group: 'Essential',
    description: 'Letters flicker on like a bad light, each settling at its own time.',
    build: (o) =>
      comp(o, [
        textLayer(o, 'text', {}, {
          animators: [
            {
              props: { opacity: 0 },
              selectors: [{ type: 'expression', basedOn: 'charsNoSpaces', amount: 'seedRandom(textIndex * 7, true); var settle = 0.15 + random(0.8); seedRandom(textIndex * 31 + Math.floor(time * 24), true); time > settle ? 0 : (random() < 0.45 ? 0 : 100)' }],
            },
          ],
        }),
      ]),
  },
  {
    id: 'flooded',
    name: 'Flooded',
    group: 'Essential',
    description: 'An outlined word fills up from the bottom.',
    build: (o) => {
      const { hw, top, bottom } = extent(o);
      const x0 = -hw - o.size;
      const x1 = hw + o.size;
      const b = bottom + o.size * 0.2;
      return comp(o, [
        textLayer(o, 'fill', { name: 'Fill', masks: [{ path: { k: [{ t: 0.2, v: rect(x0, b, x1, b), e: EASES.inOutCubic }, { t: 1.3, v: rect(x0, top - o.size * 0.2, x1, b) }] } }] }),
        textLayer(o, 'line', { name: 'Outline', transform: { position: [o.w / 2, o.h / 2 + o.size * 0.35], opacity: { k: [{ t: 0, v: 0 }, { t: 0.2, v: 100 }] } } }, { fill: '#00000000', stroke: o.color, strokeWidth: Math.max(2, o.size * 0.025) }),
      ]);
    },
  },
  {
    id: 'hangman',
    name: 'Hangman',
    group: 'Essential',
    description: 'Blanks first, then the letters are guessed one by one.',
    build: (o) =>
      comp(o, [
        textLayer(o, 'text', {}, {
          tracking: 80,
          animators: [
            {
              props: { scale: [100, 7], position: [0, o.size * 0.06] },
              selectors: [{ type: 'expression', basedOn: 'charsNoSpaces', amount: `var turn = ${turnOf('random')}; time > 0.35 + turn * 0.16 ? 0 : 100` }],
            },
          ],
        }),
      ]),
  },
  {
    id: 'interlock',
    name: 'Interlock',
    group: 'Essential',
    description: 'Letters come from above and below in turn, spaced out, and lock into one line.',
    build: (o) =>
      comp(o, [
        textLayer(o, 'text', { motionBlur: true }, {
          animators: [
            { props: { position: [0, -o.size * 0.9] }, selectors: [{ type: 'expression', basedOn: 'charsNoSpaces', amount: `  ${staggerParts(0.05, 0, 0.9, 'inOutCubic').pre} textIndex % 2 == 1 ? ${staggerParts(0.05, 0, 0.9, 'inOutCubic').val} : 0` }] },
            { props: { position: [0, o.size * 0.9] }, selectors: [{ type: 'expression', basedOn: 'charsNoSpaces', amount: `  ${staggerParts(0.05, 0, 0.9, 'inOutCubic').pre} textIndex % 2 == 0 ? ${staggerParts(0.05, 0, 0.9, 'inOutCubic').val} : 0` }] },
            { props: { tracking: 450 }, selectors: [{ type: 'range', amount: { k: [{ t: 0.6, v: 100, e: EASES.inOutExpo }, { t: 1.05, v: 0 }] } }] },
            { props: { opacity: 0 }, selectors: [{ type: 'range', amount: { k: [{ t: 0, v: 100 }, { t: 0.2, v: 0 }] } }] },
          ],
        }),
      ]),
  },
  {
    id: 'outline',
    name: 'Outline',
    group: 'Essential',
    description: 'A frame draws itself round the word while its letters close in.',
    build: (o) => {
      const { hw, top, bottom } = extent(o);
      const pad = o.size * 0.25;
      return comp(o, [
        textLayer(o, 'text', {}, { animators: [{ props: { tracking: 500, opacity: 0 }, selectors: [{ type: 'range', amount: { k: [{ t: 0.1, v: 100, e: EASES.outExpo }, { t: 0.9, v: 0 }] } }] }] }),
        {
          id: 'frame',
          name: 'Frame',
          type: 'shape',
          transform: { position: [o.w / 2, o.h / 2 + o.size * 0.35] },
          shapes: [
            {
              ty: 'group',
              items: [
                { ty: 'rect', size: [hw * 2 + pad * 2, bottom - top + pad * 1.2], position: [0, (top + bottom) / 2] },
                { ty: 'trim', start: 0, end: { k: [{ t: 0, v: 0, e: EASES.inOutCubic }, { t: 0.8, v: 100 }] }, offset: 0 },
                { ty: 'stroke', color: o.accent, width: Math.max(2, o.size * 0.03), cap: 'butt', join: 'miter' },
              ],
            },
          ],
        },
      ]);
    },
  },
  {
    id: 'peakUp',
    name: 'Peak Up',
    group: 'Essential',
    description: 'Letters rise up from behind a line, one after another.',
    build: (o) => {
      const { hw } = extent(o);
      return comp(o, [
        textLayer(o, 'text', { masks: [{ path: rect(-hw - o.size * 2, -o.size * 3, hw + o.size * 2, o.size * 0.22) }] }, { animators: [anim({ position: [0, o.size * 1.1] }, stagger(0, 0.05, 0.55, 'outExpo'))] }),
      ]);
    },
  },
  {
    id: 'radiate',
    name: 'Radiate',
    group: 'Essential',
    description: 'Letters glow in from the middle outwards, out of a blur.',
    build: (o) =>
      comp(o, [
        textLayer(o, 'text', { effects: [{ type: 'glow', p: { radius: { k: [{ t: 0, v: 40 }, { t: 1.2, v: 10 }] }, intensity: { k: [{ t: 0, v: 1.2 }, { t: 1.2, v: 0.3 }] } } }] }, {
          animators: [anim({ opacity: 0, blur: [30, 30], scale: [160, 160] }, stagger(0, 0.07, 0.6, 'outCubic', 'center'))],
        }),
      ]),
  },
  {
    id: 'repeat',
    name: 'Repeat',
    group: 'Essential',
    description: 'The word pops in while outlined copies of it slide past above and below.',
    build: (o) => {
      const row = Array.from({ length: 6 }, () => o.text).join('  ');
      const rows: Layer[] = [-2, -1, 1, 2].map((r) => {
        const y = o.h / 2 + o.size * 0.35 + r * o.size * 1.15;
        const dir = r % 2 === 0 ? 1 : -1;
        return textLayer(
          o,
          `row${r}`,
          {
            name: `Row ${r}`,
            transform: {
              position: { k: [{ t: 0.1, v: [o.w / 2 - dir * o.size * 2, y] }, { t: 2.2, v: [o.w / 2 + dir * o.size * 2, y] }] },
              opacity: { k: [{ t: 0.1, v: 0 }, { t: 0.35, v: 60 }, { t: 1.9, v: 60 }, { t: 2.2, v: 0 }] },
            },
          },
          { text: row, fill: '#00000000', stroke: o.color, strokeWidth: Math.max(1.5, o.size * 0.015) }
        );
      });
      return comp(o, [textLayer(o, 'text', { transform: { position: [o.w / 2, o.h / 2 + o.size * 0.35], scale: { k: [{ t: 0, v: [0, 0], e: EASES.outBack }, { t: 0.35, v: [100, 100] }] } } }), ...rows]);
    },
  },
  {
    id: 'rolling',
    name: 'Rolling',
    group: 'Essential',
    description: 'Letters roll up into place in 3D, one after another.',
    build: (o) => comp(o, [textLayer(o, 'text', {}, { groupAlign: [0, -35], animators: [anim({ rotationX: -90, position: [0, o.size * 0.4], opacity: 0 }, stagger(0, 0.06, 0.6, 'outBack'))] })]),
  },
  {
    id: 'shuffle',
    name: 'Shuffle',
    group: 'Essential',
    description: 'Random letters shuffle and settle into the word, left to right.',
    build: (o) =>
      comp(o, [
        textLayer(o, 'text', {}, {
          animators: [
            { props: { characterOffset: 17 }, selectors: [{ type: 'expression', basedOn: 'charsNoSpaces', amount: `time < 0.15 + (textIndex - 1) * 0.08 ? 100 : 0` }, { type: 'wiggly', mode: 'intersect', maxAmount: 100, minAmount: 15, wigglesPerSecond: 10 }] },
            anim({ opacity: 0 }, stagger(0, 0.03, 0.1, 'linear')),
          ],
        }),
      ]),
  },
  {
    id: 'sliced',
    name: 'Sliced',
    group: 'Essential',
    description: 'The word in two slices, sliding in from opposite sides to meet.',
    build: (o) => {
      const { hw, top, bottom } = extent(o);
      const mid = (top + bottom) / 2;
      const x0 = -hw - o.size;
      const x1 = hw + o.size;
      const y = o.h / 2 + o.size * 0.35;
      return comp(o, [
        textLayer(o, 'top', { name: 'Top', motionBlur: true, masks: [{ path: rect(x0, top - o.size, x1, mid) }], transform: { position: { k: [{ t: 0, v: [o.w / 2 - o.w * 0.55, y], e: EASES.outExpo }, { t: 0.7, v: [o.w / 2, y] }] } } }),
        textLayer(o, 'bottom', { name: 'Bottom', motionBlur: true, masks: [{ path: rect(x0, mid, x1, bottom + o.size) }], transform: { position: { k: [{ t: 0.08, v: [o.w / 2 + o.w * 0.55, y], e: EASES.outExpo }, { t: 0.78, v: [o.w / 2, y] }] } } }),
      ]);
    },
  },
  {
    id: 'springy',
    name: 'Springy',
    group: 'Essential',
    description: 'Letters spring up from flat, squash and stretch, and settle.',
    build: (o) => comp(o, [textLayer(o, 'text', {}, { animators: [anim({ scale: [140, 0] }, stagger(0, 0.05, 0.9, 'damped')), anim({ opacity: 0 }, stagger(0, 0.05, 0.05, 'linear'))] })]),
  },
  {
    id: 'uncover',
    name: 'Uncover',
    group: 'Essential',
    description: 'A block slides across and leaves the word behind it.',
    build: (o) => {
      const { hw, top, bottom } = extent(o);
      const x0 = -hw - o.size * 0.3;
      const x1 = hw + o.size * 0.3;
      const bw = o.size * 0.5;
      const lead = (t: number, v: number) => ({ t, v });
      const edgeKeys = [lead(0.05, x0), lead(0.85, x1)];
      return comp(o, [
        {
          id: 'block',
          name: 'Block',
          type: 'shape',
          transform: { position: [o.w / 2, o.h / 2 + o.size * 0.35], opacity: { k: [{ t: 0.8, v: 100 }, { t: 1.0, v: 0 }] } },
          shapes: [{ ty: 'group', items: [{ ty: 'rect', size: [bw, bottom - top + o.size * 0.2], position: { k: edgeKeys.map((k) => ({ t: k.t, v: [k.v + bw / 2 - bw, (top + bottom) / 2], e: EASES.inOutCubic })) } }, { ty: 'fill', color: o.accent }] }],
        },
        textLayer(o, 'text', {
          masks: [{ path: { k: [{ t: 0.05, v: rect(x0 - o.size, top - o.size, x0 - bw / 2, bottom + o.size), e: EASES.inOutCubic }, { t: 0.85, v: rect(x0 - o.size, top - o.size, x1 - bw / 2, bottom + o.size) }] } }],
        }),
      ]);
    },
  },
  // ---- More -----------------------------------------------------------------
  {
    id: 'typewriter',
    name: 'Typewriter',
    group: 'Letters',
    description: 'Typed on letter by letter, with a blinking cursor.',
    build: (o) => {
      const { hw } = extent(o);
      const n = Array.from(o.text).length;
      return comp(o, [
        textLayer(o, 'text', {}, { animators: [{ props: { opacity: 0 }, selectors: [{ type: 'range', start: { k: [{ t: 0.1, v: 0 }, { t: 0.1 + n * 0.07, v: 100 }] }, shape: 'square', smoothness: 0 }] }] }),
        {
          id: 'cursor',
          name: 'Cursor',
          type: 'shape',
          transform: { position: { x: `[thisComp.width/2 - ${hw} + linear(time, 0.1, ${0.1 + n * 0.07}, 0, ${hw * 2}) + 8, thisComp.height/2]` }, opacity: { x: 'Math.floor(time * 2.5) % 2 == 0 ? 100 : 0' } },
          shapes: [{ ty: 'group', items: [{ ty: 'rect', size: [Math.max(4, o.size * 0.06), o.size * 0.9], position: [0, 0] }, { ty: 'fill', color: o.accent }] }],
        },
      ]);
    },
  },
  {
    id: 'blurIn',
    name: 'Blur in',
    group: 'Titles',
    description: 'Comes out of a soft blur, letters spreading slightly as they sharpen.',
    build: (o) => comp(o, [textLayer(o, 'text', {}, { animators: [{ props: { blur: [40, 40], opacity: 0, tracking: 200 }, selectors: [{ type: 'range', amount: { k: [{ t: 0, v: 100, e: EASES.outCubic }, { t: 1.2, v: 0 }] } }] }] })]),
  },
  {
    id: 'slam',
    name: 'Slam',
    group: 'Titles',
    description: 'Hits from huge, shaking the picture as it lands.',
    build: (o) =>
      comp(o, [
        textLayer(o, 'text', {
          motionBlur: true,
          transform: {
            position: { x: `var k = time - 0.25; k > 0 && k < 0.4 ? value + [Math.sin(k*90)*30*(0.4-k), Math.cos(k*80)*24*(0.4-k)] : value`, v: [o.w / 2, o.h / 2 + o.size * 0.35] },
            scale: { k: [{ t: 0, v: [600, 600], e: EASES.inQuart }, { t: 0.25, v: [100, 100] }] },
            opacity: { k: [{ t: 0, v: 0 }, { t: 0.1, v: 100 }] },
          },
        }),
      ]),
  },
  {
    id: 'wave',
    name: 'Wave',
    group: 'Loop',
    description: 'Letters bob up and down in a wave, for as long as it shows.',
    build: (o) => comp(o, [textLayer(o, 'text', {}, { animators: [{ props: { position: [0, -o.size * 0.25] }, selectors: [{ type: 'expression', basedOn: 'charsNoSpaces', amount: 'Math.sin(time * 6 - textIndex * 0.6) * 100' }] }] })]),
  },
  {
    id: 'glitch',
    name: 'Glitch',
    group: 'Glitch',
    description: 'Jumps, splits its colours and swaps letters in short bursts.',
    build: (o) =>
      comp(o, [
        textLayer(o, 'text', {
          transform: { position: { x: 'seedRandom(Math.floor(time * 15), true); random() < 0.25 ? value + [random(-40, 40), random(-10, 10)] : value', v: [o.w / 2, o.h / 2 + o.size * 0.35] } },
          effects: [{ type: 'chromaticAberration', p: { amount: { x: 'seedRandom(Math.floor(time * 15) + 5, true); random() < 0.3 ? 14 : 2' } } }],
        }, { animators: [{ props: { characterOffset: 9 }, selectors: [{ type: 'expression', basedOn: 'charsNoSpaces', amount: 'seedRandom(textIndex + Math.floor(time * 12) * 13, true); random() < 0.12 ? 100 : 0' }] }] }),
      ]),
  },
  {
    id: 'neon',
    name: 'Neon',
    group: 'Glitch',
    description: 'A glowing outline that flickers on, letter by letter.',
    build: (o) =>
      comp(o, [
        textLayer(o, 'text', { effects: [{ type: 'glow', p: { radius: 30, intensity: 1.5, color: o.accent } }] }, {
          fill: '#00000000',
          stroke: o.color,
          strokeWidth: Math.max(2, o.size * 0.03),
          animators: [{ props: { opacity: 0 }, selectors: [{ type: 'expression', basedOn: 'charsNoSpaces', amount: 'seedRandom(textIndex * 3, true); var on = 0.1 + random(0.7); seedRandom(textIndex + Math.floor(time * 20), true); time > on + 0.2 ? 0 : (time > on ? (random() < 0.5 ? 100 : 0) : 100)' }] }],
        }),
      ]),
  },
  {
    id: 'wordsUp',
    name: 'Words up',
    group: 'Reveal',
    description: 'Word by word, each rising from behind a line.',
    build: (o) => {
      const { hw } = extent(o);
      return comp(o, [
        textLayer(o, 'text', { masks: [{ path: rect(-hw - o.size * 2, -o.size * 3, hw + o.size * 2, o.size * 0.25) }] }, { animators: [anim({ position: [0, o.size * 1.2] }, stagger(0, 0.12, 0.6, 'outExpo'), 'words')] }),
      ]);
    },
  },
  {
    id: 'trackingIn',
    name: 'Tracking in',
    group: 'Titles',
    description: 'A cinematic title: wide letters slowly closing in while it fades up.',
    build: (o) => comp(o, [textLayer(o, 'text', {}, { animators: [{ props: { tracking: 600, opacity: 0 }, selectors: [{ type: 'range', amount: { k: [{ t: 0, v: 100, e: EASES.outCubic }, { t: o.duration, v: 0 }] } }] }] })]),
  },
  {
    id: 'scramble',
    name: 'Decode',
    group: 'Glitch',
    description: 'Like a code being cracked: every letter cycles until it lands on its own.',
    build: (o) =>
      comp(o, [
        textLayer(o, 'text', {}, {
          animators: [{ props: { characterOffset: 25 }, selectors: [{ type: 'expression', basedOn: 'charsNoSpaces', amount: `time < 0.2 + (textIndex - 1) * 0.07 ? 4 * (1 + Math.floor(time * 30 + textIndex * 3) % 25) : 0` }] }],
        }),
      ]),
  },
];

export const presetById = (id: string) => COMP_PRESETS.find((p) => p.id === id);

const DEFAULTS = (o: PresetOptions): Required<PresetOptions> => ({
  text: o.text,
  duration: o.duration ?? 3,
  font: o.font ?? 'Montserrat',
  weight: o.weight ?? 800,
  size: o.size ?? 140,
  color: o.color ?? '#ffffff',
  accent: o.accent ?? '#ffffff',
  w: o.w ?? 1920,
  h: o.h ?? 1080,
  fadeOut: o.fadeOut ?? false,
});

/** A preset's comp for these words. */
export const buildPreset = (id: string, o: PresetOptions): Comp | null => {
  const p = presetById(id);
  if (!p) return null;
  return normalizeComp(p.build(DEFAULTS(o))) ?? null;
};

// ---- The user's own presets ------------------------------------------------

/** A comp saved as a preset: its words become a placeholder, filled in each time it is used. */
export const toUserPreset = (comp: Comp, words: string) => {
  const json = JSON.stringify(comp);
  return words ? json.split(JSON.stringify(words).slice(1, -1)).join(PLACEHOLDER) : json;
};
export const fromUserPreset = (saved: string, words: string): Comp | null => {
  try {
    return normalizeComp(JSON.parse(saved.split(PLACEHOLDER).join(JSON.stringify(words).slice(1, -1)))) ?? null;
  } catch {
    return null;
  }
};

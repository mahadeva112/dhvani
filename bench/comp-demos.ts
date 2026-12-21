// Demo comps for the motion engine bench (bench/comp.html): each uses a different part of the engine.
import type { Comp, Layer } from '../services/comp/model.ts';
import { EASES } from '../services/comp/value.ts';

const W = 1920;
const H = 1080;
const base = (layers: Layer[], duration = 3): Comp => ({ w: W, h: H, fps: 30, duration, bg: '#000000', layers });
const text = (id: string, s: string, extra: Partial<Layer> = {}, doc: Partial<NonNullable<Layer['text']>> = {}): Layer => ({
  id,
  type: 'text',
  transform: { position: [W / 2, H / 2 + 45] },
  text: { text: s, font: 'Montserrat', weight: 800, size: 130, fill: '#ffffff', justify: 'center', ...doc },
  ...extra,
});

export const DEMOS: Record<string, Comp> = {
  // Letters far apart, then snapping together with motion blur (a tracking animator).
  accordion: base([
    text('t', 'ACCORDION', { motionBlur: true }, {
      animators: [
        {
          props: { tracking: 900 },
          selectors: [{ type: 'range', amount: { k: [{ t: 0, v: 100, e: 'hold' }, { t: 1.0, v: 100, e: EASES.inOutExpo }, { t: 1.25, v: 0 }] } }],
        },
        {
          props: { opacity: 0 },
          selectors: [{ type: 'range', start: { k: [{ t: 0, v: 50, e: EASES.outCubic }, { t: 0.35, v: 0 }] }, end: { k: [{ t: 0, v: 50, e: EASES.outCubic }, { t: 0.35, v: 100 }] } }, { type: 'range', mode: 'subtract', start: 0, end: 100 }],
        },
      ],
    }),
  ]),
  // Each letter drops in turn and bounces (position animator, range offset sweeping).
  bounce: base([
    text('t', 'BOUNCE', {}, {
      animators: [
        {
          props: { position: [0, -260], opacity: 0 },
          selectors: [{ type: 'range', shape: 'rampUp', start: 0, end: 30, offset: { k: [{ t: 0, v: -30, e: EASES.outBack }, { t: 0.9, v: 100 }] } }],
        },
      ],
    }),
  ]),
  // A white box stamping on, then tilting (shape layer + parented text).
  boxed: base([
    text('t', 'BOXED', { parent: 'box', transform: { position: [0, 45] } }, { fill: '#000000', size: 120 }),
    {
      id: 'box',
      type: 'shape',
      transform: {
        position: [W / 2, H / 2],
        scale: { k: [{ t: 0, v: [0, 100], e: EASES.outExpo }, { t: 0.4, v: [100, 100] }] },
        rotation: { k: [{ t: 0.6, v: 0, e: EASES.outBack }, { t: 1.0, v: -6 }] },
      },
      shapes: [{ ty: 'group', items: [{ ty: 'rect', size: [520, 170], roundness: 6 }, { ty: 'fill', color: '#ffffff' }] }],
    },
  ]),
  // A line sweeping round like a clock hand, revealing the word behind it (track matte + trim path).
  clock: base([
    text('t', 'CLOCK', { matte: { layer: 'wedge', mode: 'alpha' } }),
    {
      id: 'wedge',
      type: 'shape',
      transform: { position: [W / 2, H / 2] },
      shapes: [{ ty: 'group', items: [{ ty: 'ellipse', size: [1400, 1400] }, { ty: 'trim', start: 0, end: { k: [{ t: 0.1, v: 0, e: EASES.inOutCubic }, { t: 0.9, v: 100 }] } }, { ty: 'stroke', color: '#ffffff', width: 1400 }] }],
    },
    {
      id: 'hand',
      type: 'shape',
      transform: { position: [W / 2, H / 2], rotation: { k: [{ t: 0.1, v: 0, e: EASES.inOutCubic }, { t: 0.9, v: 360 }] }, opacity: { k: [{ t: 0.85, v: 100 }, { t: 1.0, v: 0 }] } },
      shapes: [{ ty: 'group', items: [{ ty: 'path', path: { v: [[0, 0], [0, -330]], i: [[0, 0], [0, 0]], o: [[0, 0], [0, 0]], c: false } }, { ty: 'stroke', color: '#ffffff', width: 6 }] }],
    },
  ]),
  // Two halves of the word slide in from opposite sides and meet (masks).
  sliced: base([
    text('top', 'SLICED', {
      transform: { position: { k: [{ t: 0, v: [W / 2 - 900, H / 2 + 45], e: EASES.outExpo }, { t: 0.7, v: [W / 2, H / 2 + 45] }] } },
      masks: [{ path: { v: [[-600, -200], [600, -200], [600, -48], [-600, -48]], i: [[0, 0], [0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0], [0, 0]], c: true } }],
      motionBlur: true,
    }),
    text('bottom', 'SLICED', {
      transform: { position: { k: [{ t: 0.1, v: [W / 2 + 900, H / 2 + 45], e: EASES.outExpo }, { t: 0.8, v: [W / 2, H / 2 + 45] }] } },
      masks: [{ path: { v: [[-600, -48], [600, -48], [600, 200], [-600, 200]], i: [[0, 0], [0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0], [0, 0]], c: true } }],
      motionBlur: true,
    }),
  ]),
  // An outline word filling up from the bottom (a masked copy over an outlined one).
  flooded: base([
    text('fill', 'FLOODED', {
      masks: [{ path: { k: [{ t: 0.2, v: { v: [[-700, 60], [700, 60], [700, 60], [-700, 60]], i: [[0, 0], [0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0], [0, 0]], c: true }, e: EASES.inOutCubic }, { t: 1.2, v: { v: [[-700, -140], [700, -140], [700, 60], [-700, 60]], i: [[0, 0], [0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0], [0, 0]], c: true } }] } }],
    }),
    text('line', 'FLOODED', {}, { fill: '#00000000', stroke: '#ffffff', strokeWidth: 4 }),
  ]),
  // Letters flip up in 3D, one after another, seen through a camera that drifts.
  rolling: base([
    text('t', 'ROLLING', { threeD: true }, {
      animators: [{ props: { rotationX: -90, opacity: 0 }, selectors: [{ type: 'range', shape: 'rampUp', start: 0, end: 25, offset: { k: [{ t: 0, v: -25, e: EASES.outCubic }, { t: 1.0, v: 100 }] } }] }],
    }),
    { id: 'cam', type: 'camera', camera: { zoom: 2666.7, poi: [W / 2, H / 2, 0] }, transform: { position: { k: [{ t: 0, v: [W / 2 - 300, H / 2 - 200, -2666.7] }, { t: 3, v: [W / 2 + 300, H / 2, -2666.7] }] } } },
  ]),
  // A scramble settling letter by letter, with a glow (character offset + wiggly + effect).
  shuffle: base([
    text('t', 'SHUFFLE', { effects: [{ type: 'glow', p: { radius: 25, intensity: 0.8 } }] }, {
      animators: [{ props: { characterOffset: 13 }, selectors: [{ type: 'range', start: { k: [{ t: 0, v: 0 }, { t: 1.2, v: 100 }] } }, { type: 'wiggly', mode: 'intersect', maxAmount: 100, minAmount: 20, wigglesPerSecond: 8 }] }],
    }),
  ]),
  // Expressions: a wiggling title, a circle orbiting it, a repeater ring spinning (loopOut).
  expressions: base([
    text('t', 'WIGGLE', { transform: { position: { x: 'wiggle(3, 18)', v: [W / 2, H / 2 + 45] }, rotation: { x: 'Math.sin(time * 4) * 4' } } }),
    {
      id: 'dot',
      type: 'shape',
      transform: { position: { x: '[thisComp.width/2 + Math.cos(time*3)*520, thisComp.height/2 + Math.sin(time*3)*220]' } },
      shapes: [{ ty: 'group', items: [{ ty: 'ellipse', size: [50, 50] }, { ty: 'fill', color: '#e0262b' }] }],
    },
    {
      id: 'ring',
      type: 'shape',
      transform: { position: [W / 2, H / 2], rotation: { x: 'loopOut()', k: [{ t: 0, v: 0 }, { t: 1, v: 90 }] }, opacity: 40 },
      shapes: [
        { ty: 'group', items: [{ ty: 'rect', size: [30, 90], position: [0, -420], roundness: 15 }, { ty: 'fill', color: '#ffffff' }, { ty: 'repeater', copies: 12, transform: { rotation: 30, position: [0, 0] } }] },
      ],
    },
  ]),
  // Effects: noise-textured, displaced, linear-wiped title and a drop shadow.
  effects: base([
    text('t', 'EFFECTS', { effects: [{ type: 'turbulentDisplace', p: { amount: { k: [{ t: 0, v: 80 }, { t: 1.2, v: 0 }] }, size: 60 } }, { type: 'dropShadow', p: { distance: 14, softness: 20, opacity: 80 } }, { type: 'linearWipe', p: { completion: { k: [{ t: 2.2, v: 0 }, { t: 2.9, v: 100 }] }, feather: 60 } }] }),
    { id: 'bgSolid', type: 'solid', solid: { color: '#1b2a4a', w: W, h: H }, effects: [{ type: 'fractalNoise', p: { scale: 200, contrast: 120, evolution: { x: 'time*90' }, opacity: 35 } }] },
  ]),
};

/**
 * The motion comp model: a composition of layers, each with a tree of
 * properties that can be still, keyframed or driven by an expression — the
 * After Effects way of building motion, stored as plain JSON in the project.
 * See docs/motion-comp-engine.md.
 */
import { cleanMade, type MadeEffect } from './made.ts';
import { pathFrom } from './shapeLibrary.ts';
import { easeOf } from './value.ts';

export type Vec = number[];
/** '#rrggbb' or '#rrggbbaa'. */
export type Color = string;
/** A bezier path: vertices, in- and out-tangents (relative to their vertex), closed or not (as Lottie stores it). */
export interface PathData {
  v: [number, number][];
  i: [number, number][];
  o: [number, number][];
  c: boolean;
}

/** Swings past the next key and back, `spring` times, or drops onto it and bounces, `bounce` times; strength 0-100. */
export type Springy = { spring: number; strength: number } | { bounce: number; strength: number };
/** How a key eases to the next one: straight, held, a CSS-style cubic bezier [x1, y1, x2, y2], a spring or a bounce. */
export type Ease = 'linear' | 'hold' | [number, number, number, number] | Springy;
export interface Key<T> {
  /** Seconds from the layer's start. */
  t: number;
  v: T;
  e?: Ease;
  /** Of a place: the handles its curved way comes in and goes out by, from the place itself (After Effects' spatial tangents). */
  i?: Vec;
  o?: Vec;
  /** Of a path: how far round from the nearest place the next shape's points start, in per cent. Without it, shapes with as many points as each other go point to point. */
  turn?: number;
}
export interface Keyed<T> {
  k: Key<T>[];
  /** Of a place: one speed curve (the first key's ease) from the first key to the last; the keys between only shape the way. */
  even?: boolean;
}
export interface Expr<T> {
  /** An expression (services/comp/expression.ts); `value` in it is `v`. */
  x: string;
  v?: T;
}
export type Prop<T> = T | Keyed<T> | Expr<T>;

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'colorDodge'
  | 'colorBurn'
  | 'hardLight'
  | 'softLight'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity'
  | 'add';

export const BLEND_MODES: BlendMode[] = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'colorDodge',
  'colorBurn',
  'hardLight',
  'softLight',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
  'add',
];

export interface Transform {
  anchor?: Prop<Vec>;
  position?: Prop<Vec>;
  /** Percent, per axis. */
  scale?: Prop<Vec>;
  /** Degrees (Z). */
  rotation?: Prop<number>;
  rotationX?: Prop<number>;
  rotationY?: Prop<number>;
  /** 0-100. */
  opacity?: Prop<number>;
  /** Degrees. */
  skew?: Prop<number>;
  skewAxis?: Prop<number>;
}

export type MaskMode = 'add' | 'subtract' | 'intersect' | 'lighten' | 'darken' | 'difference' | 'none';
export interface Mask {
  name?: string;
  mode?: MaskMode;
  path: Prop<PathData>;
  /** Pixels; a pair feathers each axis on its own. */
  feather?: Prop<number>;
  opacity?: Prop<number>;
  expansion?: Prop<number>;
  inverted?: boolean;
}

export type MatteMode = 'alpha' | 'alphaInv' | 'luma' | 'lumaInv';

export interface Effect {
  type: EffectType;
  name?: string;
  enabled?: boolean;
  /** The effect's own settings, each a property (see services/comp/effects.ts for each type's). */
  p?: Record<string, Prop<unknown>>;
  /** Of a `custom` one: all of it, as it was when it was put on (services/comp/made.ts). */
  made?: MadeEffect;
}
export type EffectType =
  | 'gaussianBlur'
  | 'directionalBlur'
  | 'radialBlur'
  | 'glow'
  | 'cinemaGlow'
  | 'dropShadow'
  | 'fill'
  | 'tint'
  | 'primaryGrade'
  | 'brightnessContrast'
  | 'hueSaturation'
  | 'invert'
  | 'gradientRamp'
  | 'fractalNoise'
  | 'turbulentDisplace'
  | 'linearWipe'
  | 'radialWipe'
  | 'venetianBlinds'
  | 'mosaic'
  | 'echo'
  | 'posterizeTime'
  | 'chromaticAberration'
  | 'stroke'
  /** One made in Dhvani, carried in `made`; not in EFFECT_TYPES, which are the engine's own. */
  | 'custom';

export const EFFECT_TYPES: EffectType[] = [
  'gaussianBlur',
  'directionalBlur',
  'radialBlur',
  'glow',
  'cinemaGlow',
  'dropShadow',
  'fill',
  'tint',
  'primaryGrade',
  'brightnessContrast',
  'hueSaturation',
  'invert',
  'gradientRamp',
  'fractalNoise',
  'turbulentDisplace',
  'linearWipe',
  'radialWipe',
  'venetianBlinds',
  'mosaic',
  'echo',
  'posterizeTime',
  'chromaticAberration',
  'stroke',
];

// ---- Text ------------------------------------------------------------------

export type TextUnit = 'chars' | 'charsNoSpaces' | 'words' | 'lines';
export type SelectorMode = 'add' | 'subtract' | 'intersect' | 'min' | 'max' | 'difference';
export type RangeShape = 'square' | 'rampUp' | 'rampDown' | 'triangle' | 'round' | 'smooth';

export interface RangeSelector {
  type: 'range';
  mode?: SelectorMode;
  basedOn?: TextUnit;
  /** 'percent' (0-100) or 'index' (units counted from 0). */
  units?: 'percent' | 'index';
  start?: Prop<number>;
  end?: Prop<number>;
  offset?: Prop<number>;
  /** -100..100. */
  amount?: Prop<number>;
  shape?: RangeShape;
  /** 0-100, square shape only. */
  smoothness?: Prop<number>;
  easeHigh?: Prop<number>;
  easeLow?: Prop<number>;
  randomize?: boolean;
  seed?: number;
}
export interface WigglySelector {
  type: 'wiggly';
  mode?: SelectorMode;
  basedOn?: TextUnit;
  maxAmount?: Prop<number>;
  minAmount?: Prop<number>;
  wigglesPerSecond?: Prop<number>;
  /** 0-100: how much the units move together. */
  correlation?: Prop<number>;
  temporalPhase?: Prop<number>;
  spatialPhase?: Prop<number>;
  lockDimensions?: boolean;
  seed?: number;
}
export interface ExpressionSelector {
  type: 'expression';
  mode?: SelectorMode;
  basedOn?: TextUnit;
  /** An expression giving 0-100 per unit; it sees textIndex (from 1), textTotal and selectorValue. */
  amount: string;
}
export type TextSelector = RangeSelector | WigglySelector | ExpressionSelector;

export interface TextAnimatorProps {
  anchor?: Prop<Vec>;
  position?: Prop<Vec>;
  scale?: Prop<Vec>;
  skew?: Prop<number>;
  skewAxis?: Prop<number>;
  rotation?: Prop<number>;
  rotationX?: Prop<number>;
  rotationY?: Prop<number>;
  opacity?: Prop<number>;
  fill?: Prop<Color>;
  fillOpacity?: Prop<number>;
  stroke?: Prop<Color>;
  strokeWidth?: Prop<number>;
  /** Extra space after each unit, in 1/1000 em (as After Effects counts tracking). */
  tracking?: Prop<number>;
  blur?: Prop<Vec>;
  lineSpacing?: Prop<Vec>;
  /** Swaps each unit for a random character while selected (a scramble). */
  characterOffset?: Prop<number>;
}
export interface TextAnimator {
  name?: string;
  props: TextAnimatorProps;
  selectors: TextSelector[];
}

export interface TextDoc {
  text: Prop<string>;
  font?: string;
  size?: Prop<number>;
  weight?: number;
  italic?: boolean;
  fill?: Prop<Color>;
  stroke?: Prop<Color>;
  strokeWidth?: Prop<number>;
  /** Stroke over the fill (default) or under it. */
  strokeOver?: boolean;
  tracking?: Prop<number>;
  leading?: Prop<number>;
  justify?: 'left' | 'center' | 'right';
  caps?: 'none' | 'all' | 'small';
  /** A paragraph box: lines wrap at its width; its top-left is the layer origin. */
  box?: { w: number; h: number };
  /** What each unit turns and grows about. */
  anchorGrouping?: 'chars' | 'words' | 'lines' | 'all';
  /** Where in its unit (percent of the font size, x and y) it turns about. */
  groupAlign?: Prop<Vec>;
  animators?: TextAnimator[];
  /** Text along a path: one of the layer's masks, or a path of its own. */
  path?: { mask?: number; path?: Prop<PathData>; first?: Prop<number>; last?: Prop<number>; perpendicular?: boolean; reverse?: boolean; forceAlign?: boolean };
  /** Shadow behind every unit. */
  shadow?: { color: Color; blur: number; x: number; y: number };
}

// ---- Shapes ----------------------------------------------------------------

export interface ShapeTransform {
  anchor?: Prop<Vec>;
  position?: Prop<Vec>;
  scale?: Prop<Vec>;
  rotation?: Prop<number>;
  opacity?: Prop<number>;
  skew?: Prop<number>;
  skewAxis?: Prop<number>;
}
export type ShapeItem =
  | { ty: 'group'; name?: string; items: ShapeItem[]; transform?: ShapeTransform; hidden?: boolean; blend?: BlendMode }
  | { ty: 'rect'; size: Prop<Vec>; position?: Prop<Vec>; roundness?: Prop<number>; reverse?: boolean }
  | { ty: 'ellipse'; size: Prop<Vec>; position?: Prop<Vec>; reverse?: boolean }
  | {
      ty: 'star';
      kind?: 'star' | 'polygon';
      points: Prop<number>;
      position?: Prop<Vec>;
      rotation?: Prop<number>;
      innerRadius?: Prop<number>;
      outerRadius: Prop<number>;
      innerRoundness?: Prop<number>;
      outerRoundness?: Prop<number>;
    }
  | { ty: 'path'; path: Prop<PathData> }
  | { ty: 'fill'; color: Prop<Color>; opacity?: Prop<number>; rule?: 'nonzero' | 'evenodd'; blend?: BlendMode }
  | {
      ty: 'stroke';
      color: Prop<Color>;
      width: Prop<number>;
      opacity?: Prop<number>;
      cap?: 'butt' | 'round' | 'square';
      join?: 'miter' | 'round' | 'bevel';
      miter?: number;
      dashes?: Prop<number>[];
      dashOffset?: Prop<number>;
      blend?: BlendMode;
    }
  | {
      ty: 'gfill' | 'gstroke';
      kind?: 'linear' | 'radial';
      start: Prop<Vec>;
      end: Prop<Vec>;
      /** [offset 0-1, colour] pairs. */
      stops: Prop<[number, Color][]>;
      opacity?: Prop<number>;
      width?: Prop<number>;
      cap?: 'butt' | 'round' | 'square';
      join?: 'miter' | 'round' | 'bevel';
      rule?: 'nonzero' | 'evenodd';
    }
  | { ty: 'trim'; start?: Prop<number>; end?: Prop<number>; offset?: Prop<number>; mode?: 'together' | 'individual' }
  | {
      ty: 'repeater';
      copies: Prop<number>;
      offset?: Prop<number>;
      composite?: 'above' | 'below';
      transform?: { anchor?: Prop<Vec>; position?: Prop<Vec>; scale?: Prop<Vec>; rotation?: Prop<number>; startOpacity?: Prop<number>; endOpacity?: Prop<number> };
    }
  | { ty: 'round'; radius: Prop<number> }
  | { ty: 'offset'; amount: Prop<number>; join?: 'miter' | 'round' | 'bevel' }
  | { ty: 'merge'; mode?: 'add' | 'subtract' | 'intersect' | 'exclude' }
  | { ty: 'zigzag'; size: Prop<number>; ridges: Prop<number>; smooth?: boolean }
  | { ty: 'pucker'; amount: Prop<number> }
  | { ty: 'wiggle'; size: Prop<number>; detail: Prop<number>; speed?: Prop<number>; seed?: number }
  | { ty: 'twist'; angle: Prop<number>; center?: Prop<Vec> };

// ---- Layers ----------------------------------------------------------------

export type LayerType = 'text' | 'shape' | 'solid' | 'image' | 'model' | 'null' | 'precomp' | 'camera' | 'adjustment';
export const LAYER_TYPES: LayerType[] = ['text', 'shape', 'solid', 'image', 'model', 'null', 'precomp', 'camera', 'adjustment'];
/** What a 3D model stands in: it lights it all round and shows in what shines. */
export const SURROUNDINGS = ['studio', 'day', 'sunset', 'night', 'stage', 'fire', 'moonlight'] as const;
export type Surroundings = (typeof SURROUNDINGS)[number];
/** The longest a model's file may be in a comp, as letters: about 12 MB of it. */
export const MOST_MODEL = 16_000_000;

export interface Layer {
  locked?: boolean;
  skipTransform?: boolean;
  /** A plate that keeps its size whatever its words do (services/comp/grow.ts). */
  stays?: boolean;
  id: string;
  name?: string;
  type: LayerType;
  /** Comp seconds it shows from and to. */
  in?: number;
  out?: number;
  /** Comp second its own time (and its keys) starts at. */
  start?: number;
  /** Time stretch: 2 plays its own time at half speed. */
  stretch?: number;
  parent?: string;
  hidden?: boolean;
  solo?: boolean;
  threeD?: boolean;
  extrusion?: Prop<number>;
  lighting?: Prop<number>;
  lightType?: 'directional' | 'point' | 'spot';
  lightPosition?: Prop<Vec>;
  spotAngle?: Prop<number>;
  /** The light's own colour; white when unset. */
  lightColor?: Prop<Color>;
  /** The extrusion's colour; the face's own when unset. */
  sideColor?: Prop<Color>;
  /** How the face's edge is cut, `bevel` pixels wide: soft (the first, a shading only), a round edge or a straight cut. */
  bevelStyle?: 'soft' | 'round' | 'chamfer';
  /** What it is made of; plain when unset. */
  surface?: Surface;
  /** How big the surface's pattern is, in per cent. */
  surfaceScale?: Prop<number>;
  /** A second light from the other side, its strength in per cent, its colour and place. */
  fillLight?: Prop<number>;
  fillColor?: Prop<Color>;
  fillPosition?: Prop<Vec>;
  /** Light round the edges, from behind. */
  rimLight?: Prop<number>;
  rimColor?: Prop<Color>;
  /** What is all round 3D letters and shapes: it lights them as real metal, paint or stone and shows in what shines. Unset: the simple light of older titles. */
  surroundings?: Surroundings;
  /** On an unseen floor under it: its shadow and its mirror picture, in per cent. */
  floorShadow?: Prop<number>;
  floorReflection?: Prop<number>;
  gloss?: Prop<number>;
  bevel?: Prop<number>;
  metallic?: Prop<number>;
  roughness?: Prop<number>;
  reflection?: Prop<number>;
  castShadow?: Prop<number>;
  particles?: { rate?: number; life?: number; speed?: Prop<number>; gravity?: Prop<number>; drag?: Prop<number>; wind?: Prop<number>;
    size?: Prop<number>; floor?: Prop<number>; text?: string; colors?: Color[]; bounce?: number; turbulence?: Prop<number>; spread?: Prop<number>; shape?: 'circle' | 'confetti' | 'fire' | 'water' | 'smoke' | 'sparks' };
  pin?: { joints?: {point: Vec; offset?: Prop<Vec>; radius?: number}[]; grid?: Prop<Vec>[]; tl?: Prop<Vec>; tr?: Prop<Vec>; br?: Prop<Vec>; bl?: Prop<Vec>; point?: Prop<Vec>; offset?: Prop<Vec>; radius?: Prop<number> };
  beat?: Keyed<number>;
  audioLevel?: Keyed<number>;
  /** Turns to face the way its place moves, `orientAngle` degrees round from that. */
  orient?: boolean;
  orientAngle?: number;
  /** Moves with what is heard (services/comp/heard.ts). */
  moves?: Moves;
  /** Comes in on a word that is said. */
  cue?: Cue;
  motionBlur?: boolean;
  blend?: BlendMode;
  matte?: { layer: string; mode: MatteMode };
  /** Shows a layer used as a matte too (After Effects hides it). */
  showMatte?: boolean;
  transform?: Transform;
  masks?: Mask[];
  effects?: Effect[];
  text?: TextDoc;
  shapes?: ShapeItem[];
  solid?: { color: Prop<Color>; w: number; h: number };
  image?: { clip?: string; src: string; w: number; h: number; frames?: string[]; fps?: number };
  /** A 3D model (glTF, services/comp/glb.ts), always in 3D; its light is the layer's own (lighting, fillLight, rimLight…). */
  model?: {
    /** The .glb itself, as a data address. */
    src: string;
    name?: string;
    /** px on its longest side. */
    size?: Prop<number>;
    /** What it does by itself, by the name it has in the file ("none" for nothing; its first when unset), and how fast in per cent. */
    animation?: string;
    speed?: Prop<number>;
    /** Turns round by itself, degrees a second. */
    spin?: Prop<number>;
    surroundings?: (typeof SURROUNDINGS)[number];
    /** Per cent. */
    brightness?: Prop<number>;
    /** Read from the file as it was brought in: its animations, and its sides with the longest 1. */
    animations?: { name: string; seconds: number }[];
    dims?: number[];
  };
  precomp?: { comp: string; timeRemap?: Prop<number> };
  camera?: { orbit?: Prop<number>; elevation?: Prop<number>; dolly?: Prop<number>; zoom?: Prop<number>; poi?: Prop<Vec>; oneNode?: boolean; dof?: boolean; focus?: Prop<number>; aperture?: Prop<number> };
}

/** What moves a layer: the music's beat, the music's loudness or the voice's; and what of the layer it moves. */
export interface Moves {
  to: 'beat' | 'music' | 'voice';
  what: 'size' | 'glow' | 'move';
  /** 0-100: per cent bigger, brighter, or of a quarter of the picture up. */
  amount: number;
  /** Seconds a beat takes to die away. */
  settle?: number;
}
export const MOVES_TO: Moves['to'][] = ['beat', 'music', 'voice'];
export const MOVES_WHAT: Moves['what'][] = ['size', 'glow', 'move'];
/** The word a layer comes in on: which line of the script and which word of it, and the word itself. */
export interface Cue {
  text: string;
  line?: string;
  word?: number;
  /** Seconds before the word. */
  lead?: number;
  /** The layer's text is the word, and follows it. */
  show?: boolean;
}
/** What is heard over the comp, kept with it so it draws the same with no sound at hand: levels 0-100 at `fps`, beats in comp seconds. */
export interface Heard {
  fps: number;
  music?: number[];
  voice?: number[];
  beats?: number[];
}

export const SURFACES = ['plain', 'brushed', 'wood', 'marble', 'stone', 'glass', 'glitter'] as const;
export type Surface = (typeof SURFACES)[number];

export interface FlowNode {
 id:string; kind:'scene'|'layer'|'merge'|'effect'|'matte'; matteMode?:MatteMode; layer?:string; a?:string; b?:string;
 blend?:BlendMode; opacity?:number; effect?:Effect; disabled?:boolean; x:number; y:number
}
export interface Flow {nodes:FlowNode[];out:string}
export function flowOrder(flow:Flow):FlowNode[]|undefined{
 if(!flow||!Array.isArray(flow.nodes)||flow.nodes.length>16)return
 const map=new Map<string,FlowNode>()
 for(const n of flow.nodes){
  if(!n||typeof n.id!=='string'||!n.id||map.has(n.id)||!Number.isFinite(n.x)||!Number.isFinite(n.y))return
  if(!['scene','layer','merge','effect','matte'].includes(n.kind))return
  if(n.matteMode!==undefined&&!['alpha','alphaInv','luma','lumaInv'].includes(n.matteMode))return
  if(n.kind==='layer'&&(!n.layer||typeof n.layer!=='string'))return
  if(n.kind==='effect'&&!readEffect(n.effect))return
  if(n.opacity!==undefined&&(!Number.isFinite(n.opacity)||n.opacity<0||n.opacity>1))return
  if(n.blend&&!BLEND_MODES.includes(n.blend))return
  if(n.kind!=='merge'&&n.kind!=='matte'&&(n.b||(n.kind!=='effect'&&n.a)))return
  map.set(n.id,n)
 }
 const done=new Set<string>(),active=new Set<string>(),order:FlowNode[]=[]
 function visit(id?:string):boolean{
  if(!id||active.has(id))return false
  if(done.has(id))return true
  const n=map.get(id)
  if(!n)return false
  active.add(id)
  if((n.kind==='merge'||n.kind==='matte'||n.kind==='effect')&&!visit(n.a))return false
  if((n.kind==='merge'||n.kind==='matte')&&!visit(n.b))return false
  active.delete(id);done.add(id);order.push(n)
  return true
 }
 if(!visit(flow.out))return
 const result=order.slice()
 if(flow.nodes.every(n=>visit(n.id)))return result
}
/** What a control of a comp may be: its words, a colour, the font, its size, any number, or a layer shown or not. */
export const CONTROL_KINDS = ['text', 'color', 'font', 'size', 'number', 'show'] as const;
/** What a control sets: a property of a layer; with `asset`, of a layer in that nested comp. */
export interface ControlTarget {
  asset?: string;
  layer: string;
  path: string;
}
/** One setting of a comp shown in the Inspector (services/comp/controls.ts). */
export interface CompControl {
  id: string;
  label: string;
  kind: (typeof CONTROL_KINDS)[number];
  /** What it sets: a property path on each of these layers. */
  to: ControlTarget[];
  /** Of a number: its slider's ends and step, and what it was made at. */
  range?: [number, number, number];
  def?: number;
  /** Of a size: the scale in per cent that shows as 1. */
  unit?: number;
  /** Of a text: what else changes with it between Latin letters and the taller Indian ones (a size, a place), while it stands as it was made. */
  tall?: { layer: string; path: string; plain: number; tall: number }[];
}
/** A line as it was when its plate was made for it: what it is measured against. */
export interface GrowLine {
  layer: string;
  /** Its outline or shadow, when they are layers of their own. */
  copies?: string[];
  was: Pick<TextDoc, 'font' | 'weight' | 'italic' | 'justify' | 'caps' | 'box'> & { text: string; size: number; tracking?: number; leading?: number; scale: [number, number] };
  /** Which edge of the lines it stands with stays where it is. */
  side: 'top' | 'middle' | 'bottom';
  /** The lines right under it that it makes room with, and those beside it on one plate. */
  under?: string[];
  beside?: string[];
}
/** A shape behind lines, as big as they need it. */
export interface GrowPlate {
  layer: string;
  lines: string[];
  /** Much wider, or much higher, than its lines (or at the picture's edge): it grows that way only when they need it. */
  roomy?: { x?: boolean; y?: boolean };
  /** A disc, a star or a figure: bigger as a whole, only when its words need it. */
  round?: boolean;
  /** Its words stood out of it at one side already. */
  out?: boolean;
  /** Turned off: how much further out its left, top, right and bottom stay than it was made. */
  held?: [number, number, number, number];
}
/** Plates that go with their words (services/comp/grow.ts). */
export interface Grows {
  lines: GrowLine[];
  plates: GrowPlate[];
}
export interface Comp {
  grows?: Grows;
  /** Settings the Inspector shows. */
  controls?: CompControl[];
  /** Seconds of its start and end that keep their pace and place however long its clip is. */
  fixedEnds?: { in: number; out: number };
  flow?:Flow;
  soundtrack?: {id:string;name:string;levels:number[];fps:number;muted?:boolean};
  heard?: Heard;
  markers?:number[];
  w: number;
  h: number;
  fps: number;
  duration: number;
  /** Plays again from its start after its end. */
  loop?: boolean;
  bg?: Color;
  layers: Layer[];
  /** Other comps its precomp layers show. */
  assets?: Record<string, Omit<Comp, 'assets'>>;
  /** 0-720 degrees (180 by default). */
  shutterAngle?: number;
  /** Degrees, -360..360 (-90 by default). */
  shutterPhase?: number;
  /** Sub-frames per frame for motion blur (2-64). Unset: as many as the movement needs, 8 at least. */
  blurSamples?: number;
  gpuComposite?: boolean;
  /** Where the user put the nodes of Motion's graph, by node; the rest stand where the graph puts them. */
  nodePlaces?: Record<string, [number, number]>;
  /** Turns motion blur off for the whole comp. */
  motionBlur?: boolean;
  name?: string;
}

// ---- Normalising (untrusted JSON in, a safe comp out) ----------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, lo: number, hi: number, d: number) => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : undefined);

/** Bounded copy of untrusted JSON: no functions, no prototypes, limited depth and size. */
const plain = (v: unknown): unknown => bounded(v, 0, { n: 0 });
/**
 * A comp (or a part of one) copied, to be changed. Its words are the same ones
 * in memory, not written out again: a picture or a 3D model in it is megabytes,
 * and every step of the history has one.
 */
export const copyOf = <T>(v: T): T => {
  if (Array.isArray(v)) return v.map(copyOf) as T;
  if (typeof v !== 'object' || v === null) return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) if (x !== undefined) out[k] = copyOf(x);
  return out as T;
};
/** A path said by name ({shape: "star", size: 300}) or as an SVG's ({d: "M0 0…"}), as its points; its keys' too. */
const namedKey = (key: Record<string, unknown>) => {
  const v = pathFrom(key.v);
  // A shape by its name has points of its own making: matched by its outline, not point to point.
  return v ? { ...key, v, turn: key.turn ?? 0 } : key;
};
const drawnPath = (v: unknown): unknown => {
  if (isObj(v) && Array.isArray(v.k)) return { ...v, k: v.k.map((key) => (isObj(key) && 'v' in key ? namedKey(key) : key)) };
  return pathFrom(v) ?? v;
};
const bounded = (v: unknown, depth: number, budget: { n: number }): unknown => {
  if (++budget.n > 400_000 || depth > 40) return undefined;
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') return v.length > 200_000 ? v.slice(0, 200_000) : v;
  if (Array.isArray(v)) return v.slice(0, 20_000).map((x) => bounded(x, depth + 1, budget));
  if (isObj(v)) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      const c = bounded(k === 'path' ? drawnPath(x) : x, depth + 1, budget);
      if (c !== undefined) out[k] = c;
    }
    // Keys may name their ease ("outCubic"): kept as its curve, which is what drawing takes; an unknown one is left out.
    if (Array.isArray(out.k))
      for (const key of out.k) {
        if (!isObj(key) || key.t === undefined || key.e === undefined) continue;
        const e = easeOf(key.e);
        if (e) key.e = e;
        else delete key.e;
      }
    return out;
  }
  return undefined;
};

/** An effect the engine can draw, or null: one of its own, or a made one whose code may run. */
const readEffect = (e: unknown): Effect | null => {
  if (!isObj(e)) return null;
  if (e.type !== 'custom') return (EFFECT_TYPES as string[]).includes(String(e.type)) ? (e as unknown as Effect) : null;
  const made = cleanMade(e.made);
  return made && ({ ...e, made } as unknown as Effect);
};

const readMoves = (m: unknown): Moves | null => {
  if (!isObj(m) || !(MOVES_TO as unknown[]).includes(m.to)) return null;
  const what = (MOVES_WHAT as unknown[]).includes(m.what) ? (m.what as Moves['what']) : 'size';
  return { to: m.to as Moves['to'], what, amount: num(m.amount, 0, 100, 25), ...(m.settle !== undefined ? { settle: num(m.settle, 0.05, 3, 0.35) } : {}) };
};
const readCue = (c: unknown): Cue | null => {
  const text = isObj(c) ? str(c.text ?? c.word, 200)?.trim() : undefined;
  if (!isObj(c) || !text) return null;
  const line = typeof c.line === 'number' ? String(c.line) : str(c.line, 80);
  return {
    text,
    ...(line ? { line } : {}),
    ...(typeof c.word === 'number' && c.word >= 0 ? { word: Math.round(c.word) } : {}),
    ...(c.lead ? { lead: num(c.lead, -5, 5, 0) } : {}),
    ...(c.show === true ? { show: true } : {}),
  };
};
const levels = (v: unknown): number[] | undefined => (Array.isArray(v) && v.length ? v.slice(0, 20001).map((x) => Math.round(num(x, 0, 100, 0))) : undefined);
const readHeard = (h: unknown): Heard | undefined => {
  if (!isObj(h)) return undefined;
  const music = levels(h.music);
  const voice = levels(h.voice);
  const beats = Array.isArray(h.beats) && h.beats.length ? h.beats.slice(0, 5000).map((x) => num(x, 0, 3600, 0)) : undefined;
  return music || voice || beats ? { fps: num(h.fps, 1, 120, 30), ...(music ? { music } : {}), ...(voice ? { voice } : {}), ...(beats ? { beats } : {}) } : undefined;
};

const normalizeLayer = (raw: unknown, k: number): Layer | null => {
  if (!isObj(raw)) return null;
  const type = (LAYER_TYPES as string[]).includes(String(raw.type)) ? (raw.type as LayerType) : null;
  if (!type) return null;
  const p = plain(raw) as Record<string, unknown>;
  // Only a bounded picture, or the WebP payload from the footage importer, can
  // exceed the general string cap. Do not truncate one mid-base64.
  if (type === 'image' && isObj(raw.image) && isObj(p.image) && !Array.isArray(raw.image.frames)) {
    const src = raw.image.src;
    if (typeof src === 'string' && src.length <= 16000000 && /^data:image\/[\w.+-]+;base64,/.test(src)) p.image.src = src;
  } else if (type === 'image' && isObj(raw.image) && isObj(p.image) && Array.isArray(raw.image.frames)) {
    const srcs = [raw.image.src, ...raw.image.frames.slice(0, 600)];
    if (srcs.every(s => typeof s === 'string' && s.startsWith('data:image/webp;base64,')) &&
        srcs.reduce((n, s) => n + s.length, 0) <= 16000000) {
      p.image.src = srcs[0];
      p.image.frames = srcs.slice(1);
    } else delete p.image.frames;
  }
  if (type === 'model' && isObj(raw.model) && isObj(p.model)) {
    const src = raw.model.src;
    if (typeof src === 'string' && src.length <= MOST_MODEL && /^data:model\/gltf-binary;base64,/.test(src)) p.model.src = src;
    else delete p.model;
  }
  const layer: Layer = { ...(p as unknown as Layer), id: str(raw.id, 80) || `l${k + 1}`, type };
  if (type === 'model') {
    layer.threeD = true;
    if (layer.model?.surroundings && !SURROUNDINGS.includes(layer.model.surroundings)) delete layer.model.surroundings;
  }
  if (layer.surroundings && !SURROUNDINGS.includes(layer.surroundings)) delete layer.surroundings;
  if (layer.blend && !BLEND_MODES.includes(layer.blend)) delete layer.blend;
  if (layer.effects) layer.effects = layer.effects.flatMap((e) => readEffect(e) ?? []);
  if (layer.stretch !== undefined) layer.stretch = num(layer.stretch, -100, 100, 1) || 1;
  if (layer.orient !== undefined && layer.orient !== true) delete layer.orient;
  if (layer.orientAngle !== undefined) layer.orientAngle = num(layer.orientAngle, -360, 360, 0);
  const moves = readMoves(raw.moves);
  if (moves) layer.moves = moves;
  else delete layer.moves;
  const cue = readCue(raw.cue);
  if (cue) layer.cue = cue;
  else delete layer.cue;
  return layer;
};

const normalizeControls = (raw: unknown): CompControl[] => {
  if (!Array.isArray(raw)) return [];
  const target = (x: unknown): ControlTarget[] => {
    const [layer, path, asset] = isObj(x) ? [str(x.layer, 80), str(x.path, 200), str(x.asset, 80)] : [];
    return layer && path && !path.split('.').some((k) => ['__proto__', 'constructor', 'prototype', 'id'].includes(k)) ? [{ ...(asset ? { asset } : {}), layer, path }] : [];
  };
  const range = (r: unknown): Pick<CompControl, 'range'> => (Array.isArray(r) && r.length === 3 && r.every((n) => typeof n === 'number' && Number.isFinite(n)) && r[1] > r[0] && r[2] > 0 ? { range: r as [number, number, number] } : {});
  return raw.slice(0, 40).flatMap((c): CompControl[] => {
    if (!isObj(c) || !str(c.id, 40) || !str(c.label, 60) || !(CONTROL_KINDS as readonly string[]).includes(String(c.kind)) || !Array.isArray(c.to)) return [];
    const to = c.to.slice(0, 40).flatMap(target);
    const tall = Array.isArray(c.tall) ? c.tall.slice(0, 40).flatMap((x) => target(x).map((t) => ({ ...t, plain: num((x as Record<string, unknown>).plain, -1e5, 1e5, 0), tall: num((x as Record<string, unknown>).tall, -1e5, 1e5, 0) }))) : [];
    if (!to.length) return [];
    return [{ id: str(c.id, 40)!, label: str(c.label, 60)!, kind: c.kind as CompControl['kind'], to, ...(c.unit !== undefined ? { unit: num(c.unit, 0.01, 10000, 1) } : {}), ...(c.kind === 'number' ? { ...range(c.range), ...(typeof c.def === 'number' && Number.isFinite(c.def) ? { def: c.def } : {}) } : {}), ...(tall.length ? { tall } : {}) }];
  });
};

const readGrows = (raw: unknown): Grows | undefined => {
  if (!isObj(raw) || !Array.isArray(raw.lines) || !Array.isArray(raw.plates)) return undefined;
  const ids = (v: unknown) => (Array.isArray(v) ? v.slice(0, 40).flatMap((x) => str(x, 80) || []) : []);
  const lines = raw.lines.slice(0, 40).flatMap((l): GrowLine[] => {
    const layer = isObj(l) && str(l.layer, 80);
    if (!isObj(l) || !layer || !isObj(l.was)) return [];
    const w = l.was;
    const copies = ids(l.copies);
    const scale = Array.isArray(w.scale) ? w.scale : [];
    return [{
      layer,
      ...(copies.length ? { copies } : {}),
      side: l.side === 'top' || l.side === 'middle' ? l.side : 'bottom',
      ...(ids(l.under).length ? { under: ids(l.under) } : {}),
      ...(ids(l.beside).length ? { beside: ids(l.beside) } : {}),
      was: {
        text: str(w.text, 5000) ?? '',
        size: num(w.size, 1, 10000, 100),
        scale: [num(scale[0], 0.1, 10000, 100), num(scale[1], 0.1, 10000, 100)],
        ...(str(w.font) ? { font: str(w.font) } : {}),
        ...(w.weight !== undefined ? { weight: num(w.weight, 1, 1000, 700) } : {}),
        ...(w.italic === true ? { italic: true } : {}),
        ...(w.justify === 'left' || w.justify === 'right' || w.justify === 'center' ? { justify: w.justify } : {}),
        ...(w.caps === 'all' || w.caps === 'small' ? { caps: w.caps } : {}),
        ...(isObj(w.box) ? { box: { w: num(w.box.w, 0, 1e5, 0), h: num(w.box.h, 0, 1e5, 0) } } : {}),
        ...(w.tracking !== undefined ? { tracking: num(w.tracking, -1e4, 1e4, 0) } : {}),
        ...(w.leading !== undefined ? { leading: num(w.leading, 0, 1e5, 0) } : {}),
      },
    }];
  });
  const plates = raw.plates.slice(0, 40).flatMap((p): GrowPlate[] => {
    const layer = isObj(p) && str(p.layer, 80);
    if (!isObj(p) || !layer) return [];
    const roomy = isObj(p.roomy) ? { ...(p.roomy.x === true ? { x: true } : {}), ...(p.roomy.y === true ? { y: true } : {}) } : {};
    return [{
      layer,
      lines: ids(p.lines),
      ...(Object.keys(roomy).length ? { roomy } : {}),
      ...(p.round === true ? { round: true } : {}),
      ...(p.out === true ? { out: true } : {}),
      ...(Array.isArray(p.held) && p.held.length === 4 ? { held: p.held.map((x) => num(x, -1e5, 1e5, 0)) as [number, number, number, number] } : {}),
    }];
  });
  return lines.length && plates.length ? { lines, plates } : undefined;
};

/** A comp from untrusted JSON, or undefined when it is not one. */
export const normalizeComp = (raw: unknown): Comp | undefined => {
  if (!isObj(raw) || !Array.isArray(raw.layers)) return undefined;
  const layers = raw.layers.slice(0, 500).map(normalizeLayer).filter((l): l is Layer => Boolean(l));
  // Unique ids: a matte or parent names one layer.
  const seen = new Set<string>();
  for (const l of layers) {
    while (seen.has(l.id)) l.id = `${l.id}_`;
    seen.add(l.id);
  }
  const assets: Record<string, Omit<Comp, 'assets'>> = {};
  if (isObj(raw.assets))
    for (const [id, a] of Object.entries(raw.assets).slice(0, 100)) {
      const c = normalizeComp(isObj(a) ? { ...a, assets: undefined } : a);
      if (c) {
        const { assets: _a, ...rest } = c;
        assets[id.slice(0, 80)] = rest;
      }
    }
  const controls = normalizeControls(raw.controls);
  const heard = readHeard(raw.heard);
  const grows = readGrows(raw.grows);
  return {
    ...(grows ? { grows } : {}),
    ...(heard ? { heard } : {}),
    ...(controls.length ? { controls } : {}),
    ...(isObj(raw.fixedEnds) ? { fixedEnds: { in: num(raw.fixedEnds.in, 0, 600, 0), out: num(raw.fixedEnds.out, 0, 600, 0) } } : {}),
    ...(raw.flow&&flowOrder(raw.flow as Flow)?{flow:plain(raw.flow) as Flow}:{}),
    w: Math.round(num(raw.w, 16, 8192, 1920)),
    h: Math.round(num(raw.h, 16, 8192, 1080)),
    fps: num(raw.fps, 1, 120, 30),
    duration: num(raw.duration, 0.04, 3600, 5),
    ...(Array.isArray(raw.markers)?{markers:raw.markers.slice(0,1000).map(t=>num(t,0,3600,0))}:{}),
    ...(isObj(raw.soundtrack)&&typeof raw.soundtrack.id==='string'&&/^(audio-[a-f0-9-]{36}|tone:(Atmosphere|Low Pulse|Deep Space|Shimmer))$/.test(raw.soundtrack.id)&&Array.isArray(raw.soundtrack.levels)?{soundtrack:{
     id:raw.soundtrack.id,name:str(raw.soundtrack.name)||'Music',levels:raw.soundtrack.levels.slice(0,20001).map(x=>num(x,0,100,0)),fps:num(raw.soundtrack.fps,1,120,30),muted:raw.soundtrack.muted===true
    }}:{}),
    ...(raw.loop === true ? { loop: true } : {}),
    ...(str(raw.bg, 9) ? { bg: str(raw.bg, 9) } : {}),
    layers,
    ...(Object.keys(assets).length ? { assets } : {}),
    ...(raw.shutterAngle !== undefined ? { shutterAngle: num(raw.shutterAngle, 0, 720, 180) } : {}),
    ...(raw.shutterPhase !== undefined ? { shutterPhase: num(raw.shutterPhase, -360, 360, -90) } : {}),
    ...(raw.blurSamples !== undefined ? { blurSamples: Math.round(num(raw.blurSamples, 2, 64, 8)) } : {}),
    ...(raw.gpuComposite === true ? { gpuComposite:true } : {}),
    ...(isObj(raw.nodePlaces) ? { nodePlaces: Object.fromEntries(Object.entries(raw.nodePlaces).slice(0, 2000).filter(([, v]) => Array.isArray(v) && v.length === 2).map(([k, v]) => [k.slice(0, 120), [num((v as unknown[])[0], 0, 20000, 0), num((v as unknown[])[1], 0, 20000, 0)] as [number, number]])) } : {}),
    ...(raw.motionBlur === false ? { motionBlur: false } : {}),
    ...(str(raw.name, 120) ? { name: str(raw.name, 120) } : {}),
  };
};

export const newComp = (w = 1920, h = 1080, duration = 5, fps = 30): Comp => ({ w, h, fps, duration, layers: [] });

let idSeq = 0;
export const layerId = () => `l${Date.now().toString(36)}${(idSeq++).toString(36)}`;

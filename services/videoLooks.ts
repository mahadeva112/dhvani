/*
 * Looks: a colour grade over a stretch of the video, on its own Look lane in
 * Video edit. Each look is one 3 × 3 colour matrix, then a straight line per
 * channel (slope, and an intercept in 0..1 of full scale). The preview draws
 * it with an SVG filter (feColorMatrix, then feComponentTransfer, in sRGB) and
 * the MP4 with ffmpeg's colorchannelmixer, then lutrgb: the same sums, so what
 * is seen is what is exported. Strength mixes the look with no change.
 *
 * Colour ('grade') is a look you set yourself, as Resolve's Primaries: Lift,
 * Gamma, Gain and Offset, each a master value and a colour (hex) to lean
 * towards, then Contrast, Saturation, Hue, Temperature and Tint. Gamma adds a
 * power per channel after the straight line (feFuncX type gamma; pow in lutrgb).
 */

import { cleanHues, hueCorners, type HueCurves } from './hueCurves.ts';
import { cleanKey, cleanPictureFx, FX_SHAPES, keyMath } from '../server/lib/pictureTools.js';
import { cleanNoise } from '../server/lib/noiseClean.js';
import { lookPixel, packLut, cleanCurves, curvesAt, type GradeCurves } from './colourTools.ts';
import { cameraOf, cleanHdr, cleanLog, gridOf, needsTable, runGrade, TABLE, type HdrWheels, type LogWheels } from './gradeBake.ts';
import { cleanMix, cleanWarp, type ColourMix, type ColourWarp } from './colourWarp.ts';
import { cleanGraph, graphSteps, graphTable, hasGraph, oneTable, type ColourGraph, type GradeStep, type Part } from './colourGraph.ts';

/** One colour picked and changed, the rest left alone: its hue and how wide (degrees either side), and what becomes of it. */
export interface LookKey {
  hue: number;
  range: number;
  /** Degrees it turns round the wheel. */
  shift: number;
  /** -1 grey, 0 as it is, 1 twice as strong; -1 darker to 1 lighter. */
  sat: number;
  light: number;
  /** The preview shows what is picked, the rest grey. Never in the MP4. */
  show?: boolean;
}
/** Sharpen, vignette, and what film adds, 0–1 each (server/lib/pictureTools.js). */
export interface PictureFx {
  sharpen?: number;
  vignette?: number;
  grain?: number;
  /** How large its specks are; 0 is about a pixel. */
  grainSize?: number;
  /** A red glow round what is bright, and how far it goes. */
  halation?: number;
  halationSpread?: number;
  /** A soft glow in its own colour, and how far it goes. */
  bloom?: number;
  bloomSpread?: number;
  /** What is behind the person blurred (services/personLook.ts). */
  blur?: number;
}
/** Noise taken off V1's picture (server/lib/noiseClean.js): over time, in the picture, and in its colour, 0–1 each; and how many frames are put together. */
export interface NoiseClean {
  time: number;
  space: number;
  colour: number;
  frames: 5 | 9;
}
/** The picked colour's sums (server/lib/pictureTools.js keyMath). */
export interface KeyMath {
  masks: number[][];
  matrix: number[];
  show?: boolean;
}
/** What a version of a look keeps: all that is its look, not where it is. */
export type LookVersion = Pick<VideoLook, 'look' | 'strength' | 'grade' | 'key' | 'fx' | 'nodes' | 'only' | 'graph'>;

export type LookId = 'grade' | 'warm' | 'cool' | 'mono' | 'sepia' | 'vivid' | 'faded' | 'tealOrange' | 'golden' | 'night';

/** One of the four Primaries wheels: how much (master) and which colour it leans to (white or grey: none). */
export interface GradeWheel {
  master: number;
  color: string;
}

/** Colour's own settings, as Resolve's Primaries page. */
export interface LookGrade {
  /** Shadows: -0.5..0.5, 0 none. */
  lift: GradeWheel;
  /** Mid-tones: -1..1, 0 none; up is brighter. */
  gamma: GradeWheel;
  /** Highlights: 0..2, 1 none. */
  gain: GradeWheel;
  /** Everything: -0.5..0.5, 0 none. */
  offset: GradeWheel;
  /** 0..2, 1 none, about a mid-grey pivot. */
  contrast: number;
  /** 0..2, 1 none. */
  saturation: number;
  /** Degrees, -180..180. */
  hue: number;
  /** -100 (cooler) .. 100 (warmer). */
  temperature: number;
  /** -100 (green) .. 100 (magenta). */
  tint: number;
  /** Curves (pack 7): Master, Red, Green, Blue; unset is straight. */
  curves?: GradeCurves;
  /** A .cube LUT (pack 7), run first (camera LOG to Rec.709, or a look of your own); kept packed (16-bit, base64). */
  lut?: PackedLut;
  /** One colour's saturation, hue or light (services/hueCurves.ts), last. */
  hues?: HueCurves;
  /** The camera it was filmed with, in its log (services/gradeBake.ts CAMERAS): made normal before anything else. */
  camera?: string;
  /** Shadows, midtones and highlights each by themselves, after the wheels and Adjust. */
  log?: LogWheels;
  /** Zones by how light they are, in stops, after Log. */
  hdr?: HdrWheels;
  /** What red, green and blue are each made of (services/colourWarp.ts), after HDR. */
  mix?: ColourMix;
  /** The net over the wheel of colours, pulled: last of all. */
  warp?: ColourWarp;
}

/** A LUT as a look keeps it: its name, steps a side, and its table packed (services/colourTools.ts packLut). */
export interface PackedLut {
  name: string;
  size: number;
  data: string;
}

export const NEUTRAL_GRADE: LookGrade = {
  lift: { master: 0, color: '#ffffff' },
  gamma: { master: 0, color: '#ffffff' },
  gain: { master: 1, color: '#ffffff' },
  offset: { master: 0, color: '#ffffff' },
  contrast: 1,
  saturation: 1,
  hue: 0,
  temperature: 0,
  tint: 0,
};

export interface LookDef {
  id: LookId;
  label: string;
  /** Row-major: R' = m[0]·R + m[1]·G + m[2]·B, and so on for G' and B'. */
  matrix: number[];
  slope: [number, number, number];
  intercept: [number, number, number];
}

/** A look on the Look lane: from `start` to `end` (seconds on the dub's clock), at `strength` (0..1). */
export interface GradeNode {look:LookId; strength:number; hue:number; range:number; parallel?:boolean; bypass?:boolean}
export type GradeWindow={x:number;y:number;w:number;h:number;points?:{t:number;x:number;y:number}[]
 /** Its shape (a rectangle unless said); `path`: a drawn one's corners, shares of its box. */
 shape?:WindowShape;path?:[number,number][]
 /** How much of it, from the edge in, fades: 0 to 1. */
 soft?:number
 /** The look colours all but it. */
 outside?:boolean}
export type WindowShape='rect'|'oval'|'draw'
/** The parts of a window that are not where it is, made safe. */
const windowKind=(w:GradeWindow)=>{
 const path=Array.isArray(w.path)?w.path.filter(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)).slice(0,60).map(p=>[round(Math.min(1,Math.max(0,p[0]))),round(Math.min(1,Math.max(0,p[1])))] as [number,number]):[]
 const shape:WindowShape=w.shape==='oval'?'oval':w.shape==='draw'&&path.length>2?'draw':'rect'
 const soft=Math.min(1,Math.max(0,Number(w.soft)||0))
 return {...(shape!=='rect'&&{shape}),...(shape==='draw'&&{path}),...(soft&&{soft}),...(w.outside===true&&{outside:true})}
}
/** A window the MP4 and the preview draw through a mask, not as a plain box. */
export const isMaskedWindow=(w:GradeWindow)=>Boolean(w.shape&&w.shape!=='rect'||w.soft||w.outside)
export function windowAt(win:GradeWindow,t:number){
 const pts=win.points
 if(!pts?.length)return win
 const i=pts.findIndex(p=>p.t>=t)
 if(i<=0)return pts[i===0?0:pts.length-1]
 const a=pts[i-1],b=pts[i],f=(t-a.t)/Math.max(.0001,b.t-a.t)
 return {x:a.x+f*(b.x-a.x),y:a.y+f*(b.y-a.y)}
}
export interface VideoLook {
  window?:GradeWindow
  /** How it was done until 2026-12-31: one slider, on everything under the look, and only in the MP4. */
  denoise?:number
  noise?:NoiseClean
  nodes?:GradeNode[];
  /** The look as a graph of nodes (services/colourGraph.ts); then `look` and `grade` are only its first node's. */
  graph?: ColourGraph;
  id: string;
  start: number;
  end: number;
  look: LookId;
  strength: number;
  /** Colour's settings (look 'grade'). */
  grade?: LookGrade;
  /** One colour changed, after the rest of the look. */
  key?: LookKey;
  /** Sharpen, vignette, film grain. */
  fx?: PictureFx;
  /** Colours only the person, or only what is behind them, in the video it lies on (services/personLook.ts); unset is all of it. */
  only?: 'person' | 'background';
  /** The preview shows where it goes. Never in the MP4. */
  showOnly?: boolean;
  /** Up to three versions of it to go between; the one shown now is in the look itself. */
  versions?: (LookVersion | null)[];
  version?: number;
}

/** A look's sums at its strength: what the preview and the MP4 both apply. */
export interface LookMath {
  matrix: number[];
  slope: number[];
  intercept: number[];
  /** The power each channel is raised to last (1: none). */
  gamma: number[];
  /** Curves at the look's strength, after the rest (pack 7). */
  curves?: GradeCurves;
  /** A LUT first (pack 7), and the strength it runs at (the MP4 mixes the table with no change by it). */
  lut?: PackedLut & { strength: number };
  /** Where the six pure colours go, after everything (services/hueCurves.ts hueCorners). */
  hues?: number[];
  /** One colour changed, after everything (server/lib/pictureTools.js). */
  key?: KeyMath;
  /** Sharpen, vignette and grain at the look's strength. */
  fx?: PictureFx;
}

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** CSS's saturate(s) as a matrix. */
const saturate = (s: number) => [
  0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
  0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
  0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s,
];

export const LOOKS: LookDef[] = [
  { id: 'grade', label: 'Colour', matrix: IDENTITY, slope: [1, 1, 1], intercept: [0, 0, 0] },
  { id: 'warm', label: 'Warm', matrix: [1.06, 0.02, 0, 0, 1, 0, 0, -0.02, 0.9], slope: [1, 1, 1], intercept: [0.02, 0.01, -0.01] },
  { id: 'cool', label: 'Cool', matrix: [0.92, 0, 0.02, 0, 1, 0.02, 0.02, 0.04, 1.08], slope: [1, 1, 1], intercept: [-0.01, 0, 0.02] },
  { id: 'tealOrange', label: 'Teal & orange', matrix: [1.1, 0.05, -0.1, -0.05, 1, 0.05, -0.1, 0.1, 1.05], slope: [1.05, 1.05, 1.05], intercept: [-0.02, -0.02, 0] },
  { id: 'golden', label: 'Golden', matrix: [1.1, 0.1, -0.05, 0.05, 1.02, 0, -0.05, 0, 0.8], slope: [1, 1, 1], intercept: [0.02, 0.01, 0] },
  { id: 'vivid', label: 'Vivid', matrix: saturate(1.4), slope: [1.08, 1.08, 1.08], intercept: [-0.04, -0.04, -0.04] },
  { id: 'faded', label: 'Faded', matrix: saturate(0.75), slope: [0.85, 0.85, 0.85], intercept: [0.08, 0.08, 0.08] },
  { id: 'mono', label: 'Mono', matrix: [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722], slope: [1.05, 1.05, 1.05], intercept: [-0.02, -0.02, -0.02] },
  { id: 'sepia', label: 'Sepia', matrix: [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131], slope: [1, 1, 1], intercept: [0, 0, 0] },
  { id: 'night', label: 'Night', matrix: [0.8, 0, 0.05, 0, 0.85, 0.05, 0.05, 0.1, 1.1], slope: [0.9, 0.9, 0.9], intercept: [-0.03, -0.02, 0.02] },
];

const IDS = new Set<string>(LOOKS.map((l) => l.id));
export const lookDef = (id: LookId): LookDef => LOOKS.find((l) => l.id === id) ?? LOOKS[0];

/** How long a new look lasts, seconds. */
export const NEW_LOOK_SECONDS = 5;
/** The shortest a look can be, seconds. */
export const MIN_LOOK_SECONDS = 0.2;

const round = (v: number) => Math.round(v * 10000) / 10000 || 0;

const clampTo = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};
const HEX = /^#[0-9a-f]{6}$/i;

/** A saved grade made safe: every setting known and in range. */
export const normalizeGrade = (raw: unknown): LookGrade => {
  const g = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof LookGrade, unknown>>;
  const wheel = (w: unknown, lo: number, hi: number, none: number): GradeWheel => {
    const o = (w && typeof w === 'object' ? w : {}) as Partial<GradeWheel>;
    return { master: clampTo(o.master, lo, hi, none), color: typeof o.color === 'string' && HEX.test(o.color) ? o.color.toLowerCase() : '#ffffff' };
  };
  return {
    lift: wheel(g.lift, -0.5, 0.5, 0),
    gamma: wheel(g.gamma, -1, 1, 0),
    gain: wheel(g.gain, 0, 2, 1),
    offset: wheel(g.offset, -0.5, 0.5, 0),
    contrast: clampTo(g.contrast, 0, 2, 1),
    saturation: clampTo(g.saturation, 0, 2, 1),
    hue: clampTo(g.hue, -180, 180, 0),
    temperature: clampTo(g.temperature, -100, 100, 0),
    tint: clampTo(g.tint, -100, 100, 0),
    ...(cleanCurves(g.curves) && { curves: cleanCurves(g.curves) }),
    ...(isPackedLut(g.lut) && { lut: g.lut as PackedLut }),
    ...(cleanHues(g.hues) && { hues: cleanHues(g.hues) }),
    ...(cameraOf(g.camera) && { camera: g.camera as string }),
    ...(cleanLog(g.log) && { log: cleanLog(g.log) }),
    ...(cleanHdr(g.hdr) && { hdr: cleanHdr(g.hdr) }),
    ...(cleanMix(g.mix) && { mix: cleanMix(g.mix) }),
    ...(cleanWarp(g.warp) && { warp: cleanWarp(g.warp) }),
  };
};

/** Whether a saved LUT is whole: a name, steps 2–65, and data of about the right length. */
export const isPackedLut = (raw: unknown): raw is PackedLut => {
  const l = raw as Partial<PackedLut> | null;
  return Boolean(l) && typeof l!.name === 'string' && Number.isInteger(l!.size) && l!.size! >= 2 && l!.size! <= 65 && typeof l!.data === 'string' && Math.abs(l!.data!.length - Math.ceil((l!.size! ** 3 * 6) / 3) * 4) <= 4;
};

/** How far a colour leans from grey, per channel (-2/3..2/3; white or any grey: none). */
export const colorLean = (hex: string): [number, number, number] => {
  if (!HEX.test(hex)) return [0, 0, 0];
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const mean = (c[0] + c[1] + c[2]) / 3;
  return [c[0] - mean, c[1] - mean, c[2] - mean];
};

const times3 = (a: number[], b: number[]) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]));

/** CSS's hue-rotate(deg) as a matrix. */
const hueRotate = (deg: number) => {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [
    0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
    0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283,
    0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072,
  ];
};

/** The pivot contrast turns about: a mid-grey, as Resolve's 0.435. */
const PIVOT = 0.435;

/** Colour's sums at full strength. */
export const gradeMath = (raw: LookGrade): LookMath => {
  const g = normalizeGrade(raw);
  const t = g.temperature / 100;
  const u = g.tint / 100;
  const balance = [1 + 0.12 * t + 0.05 * u, 1 - 0.1 * u, 1 - 0.12 * t + 0.05 * u];
  const tone = [balance[0], 0, 0, 0, balance[1], 0, 0, 0, balance[2]];
  const matrix = times3(tone, times3(hueRotate(g.hue), saturate(g.saturation)));
  const lean = (w: GradeWheel) => colorLean(w.color);
  const [liftLean, gammaLean, gainLean, offsetLean] = [lean(g.lift), lean(g.gamma), lean(g.gain), lean(g.offset)];
  const slope: number[] = [];
  const intercept: number[] = [];
  const gamma: number[] = [];
  for (let c = 0; c < 3; c++) {
    const lift = g.lift.master + 0.3 * liftLean[c];
    const gain = g.gain.master * (1 + 0.6 * gainLean[c]);
    const offset = g.offset.master + 0.3 * offsetLean[c];
    // y = contrast · (lift + x·(gain − lift) − pivot) + pivot + offset
    slope.push(g.contrast * (gain - lift));
    intercept.push(g.contrast * (lift - PIVOT) + PIVOT + offset);
    gamma.push(Math.pow(2, -(g.gamma.master + 0.6 * gammaLean[c])));
  }
  return { matrix, slope, intercept, gamma };
};

const tables = new WeakMap<LookGrade, { strength: number; lut: PackedLut & { strength: number } }>();
/** A grade's table, made once for as long as it is the same. */
const tableOf = (raw: LookGrade, g: LookGrade, math: LookMath, strength: number) => {
  const kept = tables.get(raw);
  if (kept?.strength === strength) return kept.lut;
  const data = gridOf(TABLE);
  runGrade(g, math, data);
  const lut = { ...packLut({ name: 'Grade', size: TABLE, data }), strength: round(strength) };
  tables.set(raw, { strength, lut });
  return lut;
};
/** The look at its strength: its sums mixed with no change. */
const baseMath = ({ look, strength, grade }: Pick<VideoLook, 'look' | 'strength'> & { grade?: LookGrade }): LookMath => {
  const def = lookDef(look);
  const full: LookMath = look === 'grade' ? gradeMath(grade ?? NEUTRAL_GRADE) : { matrix: def.matrix, slope: def.slope, intercept: def.intercept, gamma: [1, 1, 1] };
  const s = Math.min(1, Math.max(0, strength));
  const g = look === 'grade' && grade ? normalizeGrade(grade) : null;
  // Log, HDR and a camera's log: no matrix and line can say them, so all of it is one table.
  if (g && s > 0 && needsTable(g)) return { matrix: IDENTITY, slope: [1, 1, 1], intercept: [0, 0, 0], gamma: [1, 1, 1], lut: tableOf(grade!, g, full, s) };
  return {
    matrix: full.matrix.map((v, n) => round(IDENTITY[n] + s * (v - IDENTITY[n]))),
    slope: full.slope.map((v) => round(1 + s * (v - 1))),
    intercept: full.intercept.map((v) => round(s * v)),
    gamma: full.gamma.map((v) => round(1 + s * (v - 1))),
    ...(g?.curves && s > 0 && { curves: curvesAt(g.curves, s) }),
    ...(g?.lut && s > 0 && { lut: { ...g.lut, strength: round(s) } }),
    ...(g?.hues && s > 0 && { hues: hueCorners(g.hues, s) }),
  };
};

/** The look showing at `t`: the last one on the lane that covers it. */
const bakedGrades=new WeakMap<VideoLook['nodes'] & object,{base:string;math:LookMath}>()
/** The look's sums, its picked colour and picture effects with them. */
export function lookMath(v:Pick<VideoLook,'look'|'strength'|'nodes'|'grade'|'key'|'fx'|'graph'>):LookMath{
 const math=colourMath(v)
 // Each node of a graph has its own.
 const key=v.strength>0&&!hasGraph(v)?cleanKey(v.key):undefined
 const fx=v.strength>0?cleanPictureFx(v.fx&&Object.fromEntries(Object.entries(v.fx).filter(([k])=>k!=='blur').map(([k,a])=>[k,FX_SHAPES.has(k)?a:(a??0)*Math.min(1,v.strength)]))):undefined
 return key||fx?{...math,...(key&&{key:keyMath(key,Math.min(1,v.strength))}),...(fx&&{fx})}:math
}
function colourMath(v:Pick<VideoLook,'look'|'strength'|'nodes'|'grade'|'graph'>):LookMath{
 if(v.graph&&hasGraph(v)){
  const lut=graphTable(v.graph,v.strength)
  return {...baseMath({look:'grade',strength:0}),...(lut&&{lut:{...lut,strength:1}})}
 }
 const {hues,...base}=baseMath(v)
 const whole=hues?{...base,hues}:base
 if(!v.nodes?.some(n=>!n.bypass&&n.strength)||!v.strength)return whole
 const key=JSON.stringify(base),old=bakedGrades.get(v.nodes)
 if(old?.base===key)return hues?{...old.math,hues}:old.math
 const first=lookPixel(base),steps=v.nodes.filter(n=>!n.bypass).map(n=>({...n,apply:lookPixel(baseMath({...n,strength:n.strength*v.strength}))}))
 const size=17,data=new Float32Array(size**3*3)
 let i=0
 for(let b=0;b<size;b++)for(let g=0;g<size;g++)for(let r=0;r<size;r++){
   let rgb=first(r/16,g/16,b/16)
   const source=[...rgb] as [number,number,number]
   for(const n of steps){
     const input=n.parallel?source:rgb,[x,y,z]=input,hi=Math.max(...input),d=hi-Math.min(...input)
     const hue=d===0?0:(360+60*(x===hi?(y-z)/d:y===hi?2+(z-x)/d:4+(x-y)/d))%360
     const dist=Math.abs(hue-n.hue)
     const weight=n.range===180?1:Math.min(1,d*20,Math.max(0,(n.range-Math.min(dist,360-dist))/Math.min(12,n.range)))
     const next=n.apply(x,y,z)
     for(let c=0;c<3;c++)rgb[c]=Math.min(1,Math.max(0,rgb[c]+weight*(next[c]-input[c])))
   }
   data.set(rgb,i);i+=3
 }
 const math={...baseMath({look:'grade',strength:0}),lut:{...packLut({name:'Serial grade',size,data}),strength:1}}
 bakedGrades.set(v.nodes,{base:key,math})
 // Hue curves run after the nodes, as they do after everything.
 return hues?{...math,hues}:math
}
export const lookAt = (looks: VideoLook[], t: number): VideoLook | null => {
  for (let n = looks.length - 1; n >= 0; n--) if (t >= looks[n].start && t < looks[n].end) return looks[n];
  return null;
};

/** Every look at `t`, in the order they are drawn. */
export const looksAt = (looks: VideoLook[], t: number): VideoLook[] => looks.filter((l) => t >= l.start && t < l.end);

/** How many versions a look can have. */
export const LOOK_VERSIONS = 3;
const cleanVersions = (l: Partial<VideoLook>): Pick<VideoLook, 'versions' | 'version'> | null => {
  if (!Array.isArray(l.versions)) return null;
  const version = Math.min(LOOK_VERSIONS - 1, Math.max(0, Math.round(Number(l.version) || 0)));
  const versions = Array.from({ length: LOOK_VERSIONS }, (_, n): LookVersion | null => {
    const v = l.versions![n];
    // Each checked as a look of its own; its own versions never nest.
    const whole = v && typeof v === 'object' ? normalizeLooks([{ ...v, versions: undefined, window: undefined, id: 'v', start: 0, end: 1 }])[0] : undefined;
    return whole ? versionOf(whole) : null;
  });
  return versions.some(Boolean) || version > 0 ? { versions, version } : null;
};
/** The look's own settings, as a version keeps them. */
export const versionOf = ({ look, strength, grade, key, fx, nodes, only, graph }: LookVersion): LookVersion => ({ look, strength, ...(graph && { graph }), ...(only && { only }), ...(grade && { grade }), ...(key && { key }), ...(fx && { fx }), ...(nodes?.length && { nodes }) });
/** The look with version `n` shown; what it was is kept in the version it leaves. A version never set starts as a copy of that. */
export const showVersion = <T extends LookVersion & Pick<VideoLook, 'versions' | 'version'>>(look: T, n: number): T => {
  const now = look.version ?? 0;
  if (n === now) return look;
  const kept = versionOf(look);
  const versions = Array.from({ length: LOOK_VERSIONS }, (_, i) => (i === now ? kept : look.versions?.[i] ?? null));
  const next = versions[n] ?? kept;
  const { look: _l, strength: _s, grade: _g, key: _k, fx: _f, nodes: _n, only: _o, graph: _h, ...rest } = look;
  return { ...rest, ...versionOf(next), versions, version: n } as T;
};

/** A saved list made safe: known looks, real times, strength in range, in time order. */
export const normalizeLooks = (raw: unknown): VideoLook[] => {
  if (!Array.isArray(raw)) return [];
  const out: VideoLook[] = [];
  for (const item of raw) {
    const l = item as Partial<VideoLook> | null;
    if (!l || typeof l.id !== 'string' || !IDS.has(String(l.look))) continue;
    const start = Number(l.start);
    const end = Number(l.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end - start < MIN_LOOK_SECONDS) continue;
    const strength = Number.isFinite(Number(l.strength)) ? Math.min(1, Math.max(0, Number(l.strength))) : 1;
    const nodes=Array.isArray(l.nodes)?l.nodes.slice(0,8).filter(n=>n&&IDS.has(n.look)&&n.look!=='grade').map(n=>({
      look:n.look,strength:Math.min(1,Math.max(0,Number(n.strength)||0)),hue:Math.max(0,Math.min(360,Number(n.hue)||0)),range:Math.max(1,Math.min(180,Number(n.range)||180)),bypass:!!n.bypass,parallel:!!n.parallel
    })):[]
    const graph=l.graph?cleanGraph(l.graph):undefined
    const w=l.window
    const window=w&&[w.x,w.y,w.w,w.h].every(Number.isFinite)&&w.w>0&&w.h>0?{...windowKind(w),x:w.x,y:w.y,w:w.w,h:w.h,points:Array.isArray(w.points)?w.points.filter(p=>p&&[p.t,p.x,p.y].every(Number.isFinite)).slice(0,32).sort((a,b)=>a.t-b.t):undefined}:null
    out.push({ ...(window?{window}:{}),...(l.denoise?{denoise:Math.max(0,Math.min(10,Number(l.denoise)||0))}:{}),...(cleanNoise(l.noise)&&{noise:cleanNoise(l.noise) as NoiseClean}), ...(nodes.length?{nodes}:{}),...(graph?{graph}:{}),id: l.id, start, end, look: l.look as LookId, strength, ...(l.look === 'grade' && { grade: normalizeGrade(l.grade) }), ...(cleanKey(l.key) && { key: cleanKey(l.key) }), ...(cleanPictureFx(l.fx) && { fx: cleanPictureFx(l.fx) }), ...((l.only === 'person' || l.only === 'background') && { only: l.only, ...(l.showOnly === true && { showOnly: true }) }), ...(cleanVersions(l) ?? {}) });
  }
  return out.sort((a, b) => a.start - b.start);
};

let made = 0;
/** A new look at the playhead, NEW_LOOK_SECONDS long, kept inside the video. */
export const newLook = (look: LookId, at: number, total: number): VideoLook => {
  const end = Math.min(total > 0 ? total : at + NEW_LOOK_SECONDS, at + NEW_LOOK_SECONDS);
  const start = Math.max(0, Math.min(at, end - MIN_LOOK_SECONDS));
  made += 1;
  return { id: `look_${Date.now().toString(36)}_${made}`, start, end, look, strength: 1, ...(look === 'grade' && { grade: NEUTRAL_GRADE }) };
};

/** feColorMatrix's 4 × 5 values for the sums (alpha left alone). */
export const svgMatrixValues = ({ matrix: m }: LookMath) =>
  [m[0], m[1], m[2], 0, 0, m[3], m[4], m[5], 0, 0, m[6], m[7], m[8], 0, 0, 0, 0, 0, 1, 0].join(' ');

const packed = new WeakMap<GradeStep[], unknown[]>();
/** A graph with windows as the MP4 takes it (server/lib/gradeSteps.js): its tables packed, its windows on the timeline's clock. One that is a single table is in the sums already. */
const stepsForExport = (l: VideoLook): { steps?: unknown[]; lut?: undefined } => {
  if (!l.graph) return {};
  const steps = graphSteps(l.graph, l.strength);
  if (steps.length === 0 || oneTable(steps)) return {};
  let list = packed.get(steps);
  if (!list) {
    const part = (p: Part) => ({ reg: p.reg, ...(p.lut && { lut: { size: p.lut.size, data: packLut(p.lut).data } }) });
    list = steps.map((s) => (s.kind === 'add' ? { kind: s.kind, base: part(s.base), of: s.of.map(part) } : { ...s, a: part(s.a), b: part(s.b), ...(s.weight && { weight: part(s.weight) }) }));
    packed.set(steps, list);
  }
  // Whole, the look's table is only for what shows it small.
  return { lut: undefined, steps: list.map((s) => { const w = (s as { window?: GradeWindow }).window; return w?.points ? { ...(s as object), window: { ...w, points: w.points.map((p) => ({ ...p, t: p.t + l.start })) } } : s; }) };
};

/** What takes the noise off V1 at `t`: the last look's that has it. It does not get weaker with the look, and a look on the person alone has it on all of the picture. */
export const noiseAt = (looks: VideoLook[], t: number): NoiseClean | null => looksAt(looks, t).reduce<NoiseClean | null>((now, l) => l.noise ?? now, null);
/** The same for the MP4, inside [from, to): where two looks have it, only the last one's. */
export const noiseForExport = (looks: VideoLook[], from: number, to: number): (NoiseClean & { start: number; end: number })[] => {
  const cuts = [...new Set([from, to, ...looks.filter((l) => l.noise).flatMap((l) => [l.start, l.end])])].filter((t) => t >= from && t <= to).sort((a, b) => a - b);
  const out: (NoiseClean & { start: number; end: number })[] = [];
  for (let i = 1; i < cuts.length; i++) {
    const noise = noiseAt(looks, (cuts[i - 1] + cuts[i]) / 2);
    const last = out[out.length - 1];
    if (!noise) continue;
    if (last && last.end === cuts[i - 1] && JSON.stringify({ ...last, start: 0, end: 0 }) === JSON.stringify({ ...noise, start: 0, end: 0 })) last.end = cuts[i];
    else out.push({ ...noise, start: cuts[i - 1], end: cuts[i] });
  }
  return out;
};

/** The looks the MP4 needs, inside the kept stretch [from, to): times as on the dub's clock, with their sums. */
export const looksForExport = (looks: VideoLook[], from: number, to: number) =>
  looks
    .filter((l) => l.end > from && l.start < to && l.strength > 0 && !l.only)
    .map((l) => ({ start: Math.max(l.start, from), end: Math.min(l.end, to), ...(l.window?{window:{...l.window,points:l.window.points?.map(p=>({...p,t:p.t+l.start}))}}:{}),...(l.denoise?{denoise:l.denoise}:{}), ...lookMath(l), ...stepsForExport(l) }));

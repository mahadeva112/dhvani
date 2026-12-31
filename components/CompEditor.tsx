/**
 * The motion comp editor, After Effects' way of working in a window: the
 * picture with handles, the layers, each layer's properties (stopwatch,
 * keys, expressions), the timeline with its keys, and a graph editor for how
 * each key eases into the next. Every change is a CompOp (services/comp/ops.ts).
 */
import { PlainSelect } from './PlainSelect';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Comp, CompControl, ControlTarget, Ease, Effect, Key, Layer, LayerType, Prop, ShapeItem } from '../services/comp/model.ts';
import { BLEND_MODES, EFFECT_TYPES, SURFACES, SURROUNDINGS, normalizeComp } from '../services/comp/model.ts';
import type { MadeEffect } from '../services/comp/made.ts';
import { deleteEffect, loadEffects, useEffects } from '../services/effectStore';
import { applyOps, type CompOp } from '../services/comp/ops.ts';
import { renderComp, layerHandles } from '../services/comp/render.ts';
import { emitterPreset } from '../services/comp/dynamics.ts';
import { linkVideo, playClips, hasClip, prepareClips } from '../services/comp/stream.ts';
import { beatsOf, importFootage } from '../services/comp/media.ts';
import { svgToLayers } from '../services/comp/svg.ts';
import { isModelFile, modelFrom, modelLayer } from '../services/comp/modelFile.ts';
import { modelSize } from '../services/comp/render.ts';
import { compReady } from '../services/comp/item.ts';
import { FlowEditor } from './FlowEditor';
import { EFFECT_PARAMS } from '../services/comp/effects.ts';
import { EASES, bezierEase, easeOf, isExpr, isKeyed, keyedAt, propAt, sortKeys } from '../services/comp/value.ts';
import { checkExpression } from '../services/comp/expression.ts';
import { compToLottie, lottieToComp } from '../services/comp/lottie.ts';
import { COMP_PRESETS, buildPreset } from '../services/comp/presets.ts';
import { withWords } from '../services/comp/controls.ts';
import { controlsAfter } from '../services/comp/settings.ts';
import { deleteMotion, findMotion, keepMotion, loadMotions, toKeep, useMotions, type KeptMotion } from '../services/motionStore';
import { affine, invertAffine } from '../services/comp/mat.ts';
import { ellipsePath, rectPath } from '../services/comp/path.ts';

import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bookmark,
  Box,
  Camera,
  ChartSpline,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Columns2,
  Copy,
  Crosshair,
  Database,
  Diamond,
  Download,
  Droplet,
  Eye,
  EyeOff,
  Film,
  FolderOpen,
  GitMerge,
  Group as GroupIcon,
  History,
  Image as ImageIcon,
  Keyboard,
  Layers,
  Link2,
  List,
  Lock,
  LockOpen,
  Magnet,
  Maximize,
  Minus,
  Move,
  Music2,
  PaintBucket,
  Palette,
  PanelRight,
  Pause,
  PenTool,
  Play,
  Plus,
  Redo2,
  Repeat2,
  RotateCcw,
  Save,
  ScanLine,
  Scissors,
  Search,
  Settings2,
  Shapes,
  SkipBack,
  SkipForward,
  Square,
  Star,
  StepBack,
  StepForward,
  Sun,
  Trash2,
  Type,
  Undo2,
  Ungroup,
  Volume2,
  VolumeX,
  Workflow,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Grade, drag, clock, clamp, splitOps } from './MotionWorkspace';
import { FINISHES, finishPatch, finishSample, effectSample, madeSample, lightSample, particleSample, LiveCard, Group as PlainGroup, LANE_PAD, NumIn, PART_NAMES, Ticks, fmt, nice, nicePath, effectName, rangeOf, layerColor, type Finish } from './MotionParts';
import { FontSelect } from './FontSelect';
import { AudioIcon, EffectsIcon, MediaIcon, TitlesIcon } from './icons/railIcons';
import { LayerGraph, type NodeKind } from './LayerGraph';
import { filled } from './rangeFill';
import { SplineEditor } from './SplineEditor';
import { SettingsCard } from './MotionSettings';
import { PathCard, SeveralCard, ShapeCard, SoundCards, SoundLanes, WayOverlay, outlineOf, type MotionHears } from './MotionMoves';
import { measure, soundUnder, tuneComp, type ProjectSound } from '../services/comp/heard.ts';
import { InspectorTabs, InspectorToggle, TallIcon } from './InspectorCard';
import { RowTail, type KeyControl } from './RowTail';
import { PopupMenu, type MenuItem } from './VideoInsertLane';
import { CLOSE_MOTION_EVENT, useAppBarHeight } from './stepHeaderSlot';
import './motion-workspace.css';
type Kind = 'num' | 'vec' | 'color' | 'str' | 'select' | 'bool' | 'path';
interface PropDef {
  path: string;
  label: string;
  kind: Kind;
  def: unknown;
  options?: readonly string[];
  animatable?: boolean;
  /** What it belongs to, when the same name has another range there (an effect's kind). */
  owner?: string;
  /** Its own slider: from, to and the step (a made effect says them itself). */
  range?: [number, number, number];
}

const getAt = (o: unknown, path: string) =>
  path.split('.').reduce<unknown>((x, k) => (x && typeof x === 'object' ? (x as Record<string, unknown>)[k] : undefined), o);

const transformDefs = (l: Layer, comp: Comp): PropDef[] => [
  {
    path: 'transform.anchor',
    label: 'Anchor point',
    kind: 'vec',
    def: [...(l.solid || l.image ? [(l.solid ?? l.image)!.w / 2, (l.solid ?? l.image)!.h / 2] : [0, 0]), ...(l.threeD ? [0] : [])],
    animatable: true,
  },
  {
    path: 'transform.position',
    label: 'Position',
    kind: 'vec',
    def: l.threeD ? [comp.w / 2, comp.h / 2, 0] : [comp.w / 2, comp.h / 2],
    animatable: true,
  },
  { path: 'transform.scale', label: 'Scale', kind: 'vec', def: l.threeD ? [100, 100, 100] : [100, 100], animatable: true },
  ...(l.threeD
    ? [
        ...(l.model ? [] : [{ path: 'surroundings', label: 'Surroundings', kind: 'select' as Kind, def: 'simple', options: ['simple', ...SURROUNDINGS] }]),
        { path: 'surface', label: 'Made of', kind: 'select' as Kind, def: 'plain', options: SURFACES },
        { path: 'surfaceScale', label: 'Pattern (%)', kind: 'num' as Kind, def: 100, animatable: true },
        { path: 'bevelStyle', label: 'Edge', kind: 'select' as Kind, def: 'soft', options: ['soft', 'round', 'chamfer'] },
        { path: 'extrusion', label: 'Extrusion (px)', kind: 'num' as Kind, def: 0, animatable: true },
        { path: 'lighting', label: 'Lighting (%)', kind: 'num' as Kind, def: l.model ? 60 : 0, animatable: true },
        { path: 'lightType', label: 'Light', kind: 'select' as Kind, def: 'directional', options: ['directional', 'point', 'spot'] },
        { path: 'lightPosition', label: 'Light at', kind: 'vec' as Kind, def: l.model ? [Math.round(comp.w * 0.05), Math.round(comp.h / 2 - comp.w / 2), Math.round(-comp.w * 0.7)] : [0, 0, -comp.w], animatable: true },
        { path: 'spotAngle', label: 'Cone angle', kind: 'num' as Kind, def: 45, animatable: true },
        ...Object.entries({ bevel: 0, metallic: 0, roughness: 35, reflection: 0 }).map(([path, def]) => ({
          path,
          label: path[0].toUpperCase() + path.slice(1) + (path === 'bevel' ? ' (px)' : ' (%)'),
          kind: 'num' as Kind,
          def,
          animatable: true,
        })),
        { path: 'gloss', label: 'Gloss (%)', kind: 'num' as Kind, def: 0, animatable: true },
        { path: 'castShadow', label: 'Shadow (%)', kind: 'num' as Kind, def: 0, animatable: true },
        { path: 'lightColor', label: 'Light colour', kind: 'color' as Kind, def: '#ffffff', animatable: true },
        { path: 'fillLight', label: 'Strength (%)', kind: 'num' as Kind, def: 0, animatable: true },
        { path: 'fillColor', label: 'Colour', kind: 'color' as Kind, def: '#ffffff', animatable: true },
        { path: 'fillPosition', label: 'Place', kind: 'vec' as Kind, def: [Math.round(comp.w * 1.1), Math.round(comp.h * 0.8), Math.round(-comp.w * 0.5)], animatable: true },
        { path: 'rimLight', label: 'Strength (%)', kind: 'num' as Kind, def: 0, animatable: true },
        { path: 'rimColor', label: 'Colour', kind: 'color' as Kind, def: '#ffffff', animatable: true },
        { path: 'floorShadow', label: 'Shadow (%)', kind: 'num' as Kind, def: 0, animatable: true },
        { path: 'floorReflection', label: 'Mirror (%)', kind: 'num' as Kind, def: 0, animatable: true },
        { path: 'sideColor', label: 'Side colour', kind: 'color' as Kind, def: propAt(l.text?.fill, '#ffffff', { t: 0 }), animatable: true },
        { path: 'transform.rotationX', label: 'X rotation', kind: 'num' as Kind, def: 0, animatable: true },
        { path: 'transform.rotationY', label: 'Y rotation', kind: 'num' as Kind, def: 0, animatable: true },
        { path: 'transform.rotation', label: 'Z rotation', kind: 'num' as Kind, def: 0, animatable: true },
      ]
    : [{ path: 'transform.rotation', label: 'Rotation', kind: 'num' as Kind, def: 0, animatable: true }]),
  { path: 'transform.opacity', label: 'Opacity', kind: 'num', def: 100, animatable: true },
  { path: 'transform.skew', label: 'Skew', kind: 'num', def: 0, animatable: true },
  { path: 'transform.skewAxis', label: 'Skew axis', kind: 'num', def: 0, animatable: true },
];
/** A 3D model's own settings. */
const modelDefs = (l: Layer, comp: Comp): PropDef[] => [
  { path: 'model.size', label: 'Size (px)', kind: 'num', def: modelSize(comp), animatable: true, range: [10, Math.max(comp.w, comp.h) * 1.5, 1] },
  { path: 'model.spin', label: 'Spin (° / s)', kind: 'num', def: 0, animatable: true, range: [-180, 180, 1] },
  { path: 'model.surroundings', label: 'Surroundings', kind: 'select', def: 'studio', options: SURROUNDINGS },
  { path: 'model.brightness', label: 'Brightness (%)', kind: 'num', def: 100, animatable: true, range: [0, 300, 1] },
  ...(l.model?.animations?.length
    ? [
        { path: 'model.animation', label: 'Animation', kind: 'select' as Kind, def: l.model.animations[0].name, options: [...l.model.animations.map((a) => a.name), 'none'] },
        { path: 'model.speed', label: 'Its speed (%)', kind: 'num' as Kind, def: 100, animatable: true, range: [0, 300, 1] as [number, number, number] },
      ]
    : []),
];
const particleDefs: PropDef[] = [
  { path: 'shape', label: 'Shape', kind: 'select', def: 'confetti', options: ['confetti', 'circle', 'fire', 'smoke', 'water', 'sparks'] },
  { path: 'text', label: 'Text override', kind: 'str', def: '' },
  { path: 'bounce', label: 'Bounce (%)', kind: 'num', def: 55 },
  { path: 'rate', label: 'Births / sec', kind: 'num', def: 85 },
  { path: 'life', label: 'Life (s)', kind: 'num', def: 3 },
  ...Object.entries({ speed: 600, gravity: 800, drag: 0, wind: 0, size: 18, floor: 450, turbulence: 0, spread: 100 }).map(([path, def]) => ({
    path,
    label: path[0].toUpperCase() + path.slice(1),
    kind: 'num' as Kind,
    def,
    animatable: true,
  })),
];
const pinDefs = ({ w, h }: Comp): PropDef[] => [
  ...Object.entries({ tl: [0, 0], tr: [w, 0], br: [w, h], bl: [0, h], point: [w / 2, h / 2], offset: [0, 0] }).map(([path, def], i) => ({
    path,
    label: ['Top left', 'Top right', 'Bottom right', 'Bottom left', 'Bend center', 'Bend offset'][i],
    kind: 'vec' as Kind,
    def,
    animatable: true,
  })),
  { path: 'radius', label: 'Bend radius', kind: 'num', def: 200, animatable: true },
  ...Array.from({ length: 9 }, (_, i) => ({
    path: 'grid.' + i,
    label: 'Mesh ' + (1 + Math.floor(i / 3)) + ',' + (1 + (i % 3)),
    kind: 'vec' as Kind,
    def: [0, 0],
    animatable: true,
  })),
];

const TEXT_DEFS: PropDef[] = [
  { path: 'text.text', label: 'Source text', kind: 'str', def: '', animatable: true },
  { path: 'text.font', label: 'Font', kind: 'str', def: 'Montserrat' },
  { path: 'text.weight', label: 'Weight', kind: 'num', def: 700 },
  { path: 'text.size', label: 'Size', kind: 'num', def: 100, animatable: true },
  { path: 'text.fill', label: 'Fill', kind: 'color', def: '#ffffff', animatable: true },
  { path: 'text.stroke', label: 'Stroke', kind: 'color', def: '#000000', animatable: true },
  { path: 'text.strokeWidth', label: 'Stroke width', kind: 'num', def: 0, animatable: true },
  { path: 'text.tracking', label: 'Tracking', kind: 'num', def: 0, animatable: true },
  { path: 'text.leading', label: 'Leading', kind: 'num', def: 120, animatable: true },
  { path: 'text.justify', label: 'Justify', kind: 'select', def: 'center', options: ['left', 'center', 'right'] },
  { path: 'text.anchorGrouping', label: 'Anchor grouping', kind: 'select', def: 'chars', options: ['chars', 'words', 'lines', 'all'] },
  { path: 'text.groupAlign', label: 'Grouping alignment', kind: 'vec', def: [0, 0], animatable: true },
];
const ANIM_PROPS: Record<string, { kind: Kind; def: unknown }> = {
  position: { kind: 'vec', def: [0, 100] },
  anchor: { kind: 'vec', def: [0, 0] },
  scale: { kind: 'vec', def: [0, 0] },
  rotation: { kind: 'num', def: 90 },
  rotationX: { kind: 'num', def: -90 },
  rotationY: { kind: 'num', def: 90 },
  skew: { kind: 'num', def: 20 },
  opacity: { kind: 'num', def: 0 },
  fill: { kind: 'color', def: '#e0262b' },
  stroke: { kind: 'color', def: '#ffffff' },
  strokeWidth: { kind: 'num', def: 4 },
  tracking: { kind: 'num', def: 500 },
  blur: { kind: 'vec', def: [20, 20] },
  characterOffset: { kind: 'num', def: 10 },
};
const SELECTOR_DEFS: PropDef[] = [
  { path: 'start', label: 'Start', kind: 'num', def: 0, animatable: true },
  { path: 'end', label: 'End', kind: 'num', def: 100, animatable: true },
  { path: 'offset', label: 'Offset', kind: 'num', def: 0, animatable: true },
  { path: 'amount', label: 'Amount', kind: 'num', def: 100, animatable: true },
  { path: 'basedOn', label: 'Based on', kind: 'select', def: 'chars', options: ['chars', 'charsNoSpaces', 'words', 'lines'] },
  { path: 'shape', label: 'Shape', kind: 'select', def: 'square', options: ['square', 'rampUp', 'rampDown', 'triangle', 'round', 'smooth'] },
  { path: 'mode', label: 'Mode', kind: 'select', def: 'add', options: ['add', 'subtract', 'intersect', 'min', 'max', 'difference'] },
  { path: 'easeHigh', label: 'Ease high', kind: 'num', def: 0, animatable: true },
  { path: 'easeLow', label: 'Ease low', kind: 'num', def: 0, animatable: true },
  { path: 'randomize', label: 'Randomize order', kind: 'bool', def: false },
];
const MASK_DEFS: PropDef[] = [
  { path: 'mode', label: 'Mode', kind: 'select', def: 'add', options: ['add', 'subtract', 'intersect', 'difference', 'none'] },
  { path: 'feather', label: 'Feather', kind: 'num', def: 0, animatable: true },
  { path: 'opacity', label: 'Opacity', kind: 'num', def: 100, animatable: true },
  { path: 'expansion', label: 'Expansion', kind: 'num', def: 0, animatable: true },
  { path: 'inverted', label: 'Inverted', kind: 'bool', def: false },
];

const kindOf = (v: unknown): Kind =>
  typeof v === 'number'
    ? 'num'
    : Array.isArray(v)
      ? 'vec'
      : typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v)
        ? 'color'
        : typeof v === 'boolean'
          ? 'bool'
          : 'str';

const LAYER_TEMPLATES: Record<string, (comp: Comp) => Partial<Layer> & { type: LayerType }> = {
  Text: () => ({
    type: 'text',
    name: 'Text',
    text: { text: 'TEXT', font: 'Montserrat', weight: 800, size: 140, fill: '#ffffff', justify: 'center' },
  }),
  Particles: () => ({ type: 'shape', name: 'Particles', particles: {} }),
  Rectangle: () => ({
    type: 'shape',
    name: 'Rectangle',
    shapes: [
      {
        ty: 'group',
        items: [
          { ty: 'rect', size: [400, 200], roundness: 0 },
          { ty: 'fill', color: '#ffffff' },
        ],
      },
    ],
  }),
  Ellipse: () => ({
    type: 'shape',
    name: 'Ellipse',
    shapes: [
      {
        ty: 'group',
        items: [
          { ty: 'ellipse', size: [300, 300] },
          { ty: 'fill', color: '#ffffff' },
        ],
      },
    ],
  }),
  Star: () => ({
    type: 'shape',
    name: 'Star',
    shapes: [
      {
        ty: 'group',
        items: [
          { ty: 'star', points: 5, outerRadius: 160, innerRadius: 70 },
          { ty: 'fill', color: '#ffd400' },
        ],
      },
    ],
  }),
  Line: () => ({
    type: 'shape',
    name: 'Line',
    shapes: [
      {
        ty: 'group',
        items: [
          {
            ty: 'path',
            path: {
              v: [
                [-300, 0],
                [300, 0],
              ],
              i: [
                [0, 0],
                [0, 0],
              ],
              o: [
                [0, 0],
                [0, 0],
              ],
              c: false,
            },
          },
          { ty: 'trim', start: 0, end: 100 },
          { ty: 'stroke', color: '#ffffff', width: 6 },
        ],
      },
    ],
  }),
  Solid: (c) => ({ type: 'solid', name: 'Solid', solid: { color: '#202024', w: c.w, h: c.h } }),
  Null: () => ({ type: 'null', name: 'Null' }),
  Camera: (c) => ({
    type: 'camera',
    name: 'Camera',
    camera: { zoom: c.w * 1.38889, poi: [c.w / 2, c.h / 2, 0] },
    transform: { position: [c.w / 2, c.h / 2, -c.w * 1.38889] },
  }),
  Adjustment: () => ({ type: 'adjustment', name: 'Adjustment', effects: [] }),
};

// ---- Small inputs ------------------------------------------------------------

const AXES = ['X', 'Y', 'Z'];
const WEIGHTS = [['300', 'Light'], ['400', 'Regular'], ['500', 'Medium'], ['600', 'Semibold'], ['700', 'Bold'], ['800', 'Extra bold'], ['900', 'Black']];
const ValueIn: React.FC<{ kind: Kind; v: unknown; def?: unknown; path?: string; owner?: string; range?: PropDef['range']; label?: string; sample?: string; options?: readonly string[]; onV: (v: unknown) => void }> = ({ kind, v, def, path = '', owner, range: own, label, sample, options, onV }) => {
  if (path === 'text.weight')
    return (
      <PlainSelect aria-label={label} value={String(v)} onChange={(e) => onV(Number(e.target.value))}>
        {(WEIGHTS.some(([w]) => w === String(v)) ? WEIGHTS : [...WEIGHTS, [String(v), String(v)]]).map(([w, name]) => (
          <option key={w} value={w}>
            {name}
          </option>
        ))}
      </PlainSelect>
    );
  if (path === 'text.font')
    return (
      <span className="ms-font">
        <FontSelect value={String(v ?? '')} onChange={onV} ariaLabel="Font" className="w-full" sample={sample} />
      </span>
    );
  if (path === 'text.text')
    return <textarea className="ms-text" aria-label={label} rows={Math.min(4, Math.max(2, String(v ?? '').split('\n').length))} value={String(v ?? '')} onChange={(e) => onV(e.target.value)} />;
  if (kind === 'num') {
    const name = path.split('.').pop()!;
    const range = own ?? (owner === 'custom' ? undefined : rangeOf(name, owner ?? (path.startsWith('text.') ? 'text' : undefined)));
    const now = Number(v) || 0;
    return (
      <>
        {range && <input type="range" style={filled(now, range[0], range[1])} aria-label={label} min={range[0]} max={range[1]} step={range[2]} value={clamp(now, range[0], range[1])} onChange={(e) => onV(Number(e.target.value))} />}
        <NumIn v={now} onV={onV} label={label} drag={own?.[2]} />
      </>
    );
  }
  if (kind === 'vec') {
    // A layer made 3D still holds two numbers: the third is its default, there to be set.
    const start = Array.isArray(def) ? def : [0, 0];
    const given = Array.isArray(v) ? v : start;
    const a = given.length < start.length ? [...given, ...start.slice(given.length)] : given;
    return (
      <span className="ms-vec">
        {a.map((x, i) => (
          <label key={i}>
            {AXES[i]}
            <NumIn label={`${label ?? ''} ${AXES[i]}`} v={Number(x) || 0} onV={(n) => onV(a.map((y, j) => (j === i ? n : y)))} w="w-14" drag={own?.[2]} />
          </label>
        ))}
      </span>
    );
  }
  if (kind === 'color')
    return (
      <span className="flex items-center gap-1">
        <input
          type="color"
          value={String(v || '#ffffff').slice(0, 7)}
          onChange={(e) => onV(e.target.value + (String(v ?? '').length === 9 ? String(v).slice(7) : ''))}
          className="w-6 h-6 bg-transparent"
        />
        <input
          value={String(v ?? '')}
          onChange={(e) => onV(e.target.value)}
          className="w-20 h-6 rounded bg-[#0f1013] border border-edge px-1 text-[11px] font-mono text-slate-200"
        />
      </span>
    );
  if (kind === 'select')
    return (
      <PlainSelect
        value={String(v ?? options?.[0] ?? '')}
        onChange={(e) => onV(e.target.value)}
        className="h-6 rounded bg-[#0f1013] border border-edge px-1 text-[11.5px] text-slate-200"
      >
        {options?.map((o) => (
          <option key={o} value={o}>
            {nice(o)}
          </option>
        ))}
      </PlainSelect>
    );
  if (kind === 'path') return <span className="text-[11px] text-slate-400">{(v as { v?: unknown[] })?.v?.length ?? 0} points</span>;
  if (kind === 'bool') return <input type="checkbox" checked={Boolean(v)} onChange={(e) => onV(e.target.checked)} />;
  return (
    <input
      value={String(v ?? '')}
      onChange={(e) => onV(e.target.value)}
      className="ms-words"
    />
  );
};

interface Ed {
  comp: Comp;
  commit: (ops: CompOp[]) => void;
  lt: (l: Layer | null) => number;
  setT: (t: number) => void;
  selProp: { base: string; path: string; t?: number } | null;
  setSelProp: (p: { base: string; path: string; t?: number } | null) => void;
  setNote: (m: string) => void;
  /** Inside another motion: what Video edit shows is set on that one. */
  inside: boolean;
}

/** What ↺ writes: nothing, so the setting starts as it does, but for the ones a letter animator or a puppet pin can't be without. */
/** A made effect's settings as rows, with the names and sliders it says. */
const madeDefs = (made: MadeEffect): PropDef[] =>
  Object.entries(made.settings).map(([path, s]) => {
    const span = s.min !== undefined && s.max !== undefined ? s.max - s.min : 0;
    return {
      path,
      label: s.label ?? nice(path),
      kind: ({ number: 'num', color: 'color', point: 'vec', switch: 'bool' } as const)[s.kind],
      def: s.def,
      owner: 'custom',
      animatable: s.kind !== 'switch',
      ...(s.kind === 'number' && span > 0 && { range: [s.min!, s.max!, span <= 2 ? 0.01 : span <= 20 ? 0.1 : 1] as [number, number, number] }),
      // Shares of the picture: a pixel of dragging is a hundredth.
      ...(s.kind === 'point' && { range: [0, 1, 0.01] as [number, number, number] }),
    };
  });
const startValue = (base: string, def: PropDef) => (/^text\.animators\.\d+\.props$|^pin\.joints\./.test(base) ? def.def : null);

/** One property row: its name, value at the playhead, then ◆ and ↺ (RowTail); its expression is under a right-click. */
const PropRow: React.FC<{ base: string; def: PropDef; layerId: string; ed: Ed; /** Takes the row itself away: an animator's own property. */ onRemove?: () => void }> = ({ base, def, layerId, ed, onRemove }) => {
  const { comp, commit, lt, setT, selProp, setSelProp, setNote } = ed;
  const full = base ? `${base}.${def.path}` : def.path;
  const l = comp.layers.find((x) => x.id === layerId)!;
  const raw = getAt(l, full) as Prop<unknown> | undefined;
  const keyed = isKeyed(raw) || (isExpr(raw) && Boolean((raw as { k?: unknown[] }).k?.length));
  const expr = isExpr(raw) ? (raw as { x: string }).x : null;
  const at = lt(l);
  const value = propAt(raw, def.def, { t: at });
  const keys: Key<unknown>[] = isKeyed(raw)
    ? sortKeys(raw.k)
    : isExpr(raw) && (raw as { k?: Key<unknown>[] }).k
      ? sortKeys((raw as { k: Key<unknown>[] }).k)
      : [];
  const onKey = keys.find((k) => Math.abs(k.t - at) < 0.5 / comp.fps);
  const [showX, setShowX] = useState(Boolean(expr));
  const [xTxt, setXTxt] = useState(expr ?? '');
  const setV = (v: unknown) =>
    commit([
      keyed
        ? { op: 'key', layer: layerId, path: full, t: at, v, ...(onKey?.e ? { e: onKey.e } : {}) }
        : isExpr(raw)
          ? { op: 'set', layer: layerId, path: `${full}.v`, value: v }
          : { op: 'set', layer: layerId, path: full, value: v },
    ]);
  const selected = selProp?.path === full;
  const changed = !keyed && !expr && raw !== undefined && def.kind !== 'path' && def.path !== 'text.text' && JSON.stringify(value) !== JSON.stringify(def.def);
  const go = (k: Key<unknown> | undefined) => k && setT(k.t * (l.stretch || 1) + (l.start ?? 0));
  const canReset = def.kind !== 'path' && full !== 'text.text';
  const before = [...keys].reverse().find((x) => x.t < at - 1e-6);
  const after = keys.find((x) => x.t > at + 1e-6);
  const rowKeys: KeyControl = {
    state: !keyed ? 'none' : onKey ? 'on' : 'off',
    onToggle: () => commit([onKey ? { op: 'unkey', layer: layerId, path: full, t: onKey.t } : { op: 'key', layer: layerId, path: full, t: at, v: value }]),
    onPrev: before ? () => go(before) : null,
    onNext: after ? () => go(after) : null,
  };
  const [rowMenu, setRowMenu] = useState<{ x: number; y: number } | null>(null);
  const tall = full === 'text.text';
  // Whether Video edit's Inspector can have a row for it, and the one it has.
  const settable: CompControl['kind'] | null = ed.inside || expr ? null : tall ? 'text' : full === 'text.font' ? 'font' : def.kind === 'color' ? 'color' : def.kind === 'num' && full !== 'text.weight' ? 'number' : null;
  const isHere = (t: ControlTarget) => !t.asset && t.layer === layerId && t.path === full;
  const shownAs = settable ? comp.controls?.find((c) => c.to.some(isHere)) : undefined;
  const slider = def.range ?? rangeOf(full.split('.').pop()!, def.owner ?? (full.startsWith('text.') ? 'text' : undefined));
  const plainName = tall ? (comp.controls?.some((c) => c.kind === 'text') ? l.name || 'Words' : 'Words') : settable === 'font' ? 'Font' : `${l.name || nice(l.type)} ${def.label.toLowerCase()}`;
  let freshName = plainName;
  for (let n = 2; comp.controls?.some((c) => c.label.toLowerCase() === freshName.toLowerCase()); n++) freshName = `${plainName} ${n}`;
  /** One at its default holds nothing yet: it is given that first. */
  const toStand: CompOp[] = raw === undefined ? [{ op: 'set', layer: layerId, path: full, value: startValue(base, def) ?? def.def }] : [];
  const takeOff = (c: CompControl): CompOp[] => [c.to.length > 1 ? { op: 'settings', list: comp.controls!.map((x) => (x === c ? { ...x, to: x.to.filter((t) => !isHere(t)) } : x)) } : { op: 'setting', name: c.id, off: true }];
  return (
    <div
      className={selected ? 'ms-prop ms-prop-on' : 'ms-prop'}
      onContextMenu={(e) => {
        if ((e.target as HTMLElement).closest('textarea, input:not([type="range"])')) return;
        e.preventDefault();
        setRowMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      {rowMenu && (
        <PopupMenu
          x={rowMenu.x}
          y={rowMenu.y}
          title={def.label}
          label={`${def.label}: menu`}
          groups={[
            [
              { label: 'Back to how it starts', icon: RotateCcw, on: () => commit([{ op: 'set', layer: layerId, path: full, value: startValue(base, def) }]), disabled: raw === undefined || def.kind === 'path' || tall },
              { label: 'Take every keyframe off (keeps the value here)', icon: Diamond, on: () => commit([{ op: 'set', layer: layerId, path: full, value }]), disabled: !keyed },
              { label: showX ? 'Close the expression' : 'Expression', on: () => setShowX((x) => !x), disabled: !def.animatable },
            ],
            ...(settable ? [[
              { label: 'Show in Video edit', icon: PanelRight, checked: Boolean(shownAs), on: () => commit(shownAs ? takeOff(shownAs) : [...toStand, { op: 'setting', name: freshName, layer: layerId, path: full, ...(settable === 'number' && slider ? { range: slider } : {}) }]) },
              ...(comp.controls ?? []).filter((c) => c.kind === settable && c !== shownAs).slice(0, 6).map((c) => ({ label: `Together with “${c.label}”`, icon: Link2, on: () => commit([...toStand, { op: 'setting' as const, name: c.id, layer: layerId, path: full }]) })),
            ]] : []),
            ...(onRemove ? [[{ label: 'Take this property off', icon: Trash2, on: onRemove, danger: true }]] : []),
          ]}
          onClose={() => setRowMenu(null)}
        />
      )}
      <div data-tall={tall}>
        {onRemove && (
          <button type="button" title={`Take ${def.label} off this animator`} aria-label={`Take ${def.label} off this animator`} onClick={onRemove} className="ms-prop-off">
            <X />
          </button>
        )}
        <button type="button" onClick={() => setSelProp({ base, path: full })} className="ms-prop-name" data-changed={changed || keyed} data-shown={Boolean(shownAs) || undefined} title={`${def.label}${shownAs ? `: in Video edit as “${shownAs.label}”. Right-click for more` : ': right-click for its expression, to show it in Video edit, and more'}`}>
          {def.label}
        </button>
        <span className="ms-value">
          <ValueIn kind={def.kind} v={value} def={def.def} path={full} owner={def.owner} range={def.range} label={def.label} sample={typeof l.text?.text === 'string' ? l.text.text : undefined} options={def.options} onV={setV} />
        </span>
        {expr && (
          <button type="button" title="Moved by an expression: click to see it" aria-pressed={showX} onClick={() => setShowX((x) => !x)} className="ms-prop-tool italic text-emerald-300!">
            ƒx
          </button>
        )}
        <RowTail
          label={def.label}
          keyed={def.animatable ? rowKeys : null}
          changed={(changed || keyed || Boolean(expr)) && canReset}
          onReset={canReset ? () => commit([{ op: 'set', layer: layerId, path: full, value: startValue(base, def) }]) : undefined}
        />
      </div>
      {showX && (
        <div className="flex gap-1 pb-1">
          <textarea
            value={xTxt}
            onChange={(e) => setXTxt(e.target.value)}
            rows={2}
            placeholder='wiggle(2, 20)   •   loopOut("cycle")   •   js: return value + audioLevel'
            className="flex-1 rounded bg-[#0b0c0f] border border-edge p-1 font-mono text-[11px] text-emerald-200"
          />
          <div className="flex flex-col gap-1">
            <button
              type="button"
              onClick={() => {
                const err = xTxt.trim() ? checkExpression(xTxt) : null;
                if (err) return setNote(`Expression: ${err}`);
                commit([{ op: 'expr', layer: layerId, path: full, x: xTxt.trim() ? xTxt : null }]);
              }}
              className="px-2 py-0.5 rounded bg-indigo-500 text-white text-[11px]"
            >
              Use
            </button>
            {expr && (
              <button
                type="button"
                onClick={() => commit([{ op: 'expr', layer: layerId, path: full, x: null }])}
                className="px-2 py-0.5 rounded bg-slate-700 text-[11px] text-slate-200"
              >
                Off
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/** Every settings row among `children`, through divs and lists. */
const rowsIn = (children: React.ReactNode): React.ComponentProps<typeof PropRow>[] =>
  React.Children.toArray(children).flatMap((child) => {
    if (!React.isValidElement<{ children?: React.ReactNode }>(child)) return [];
    if (child.type === PropRow) return [child.props as unknown as React.ComponentProps<typeof PropRow>];
    return rowsIn(child.props.children);
  });
/** ◆ and ↺ for several rows at once: a section's head. */
const SectionTail: React.FC<{ label: string; rows: React.ComponentProps<typeof PropRow>[] }> = ({ label, rows }) => {
  if (!rows.length) return <RowTail label={label} />;
  const { ed, layerId } = rows[0];
  const l = ed.comp.layers.find((x) => x.id === layerId)!;
  const at = ed.lt(l);
  const read = rows.map(({ base, def }) => {
    const path = base ? `${base}.${def.path}` : def.path;
    const raw = getAt(l, path) as Prop<unknown> | undefined;
    const keys: Key<unknown>[] = isKeyed(raw) ? sortKeys(raw.k) : isExpr(raw) ? sortKeys((raw as { k?: Key<unknown>[] }).k ?? []) : [];
    return { path, base, def, raw, keys, here: keys.find((k) => Math.abs(k.t - at) < 0.5 / ed.comp.fps), value: propAt(raw, def.def, { t: at }) };
  });
  const moving = read.filter((x) => x.def.animatable && x.def.kind !== 'path' && x.path !== 'text.text');
  const times = moving.flatMap((x) => x.keys.map((k) => k.t));
  const past = Math.max(...times.filter((x) => x < at - 1e-6));
  const next = Math.min(...times.filter((x) => x > at + 1e-6));
  const every = moving.length > 0 && moving.every((x) => x.here);
  const go = (t: number) => ed.setT(t * (l.stretch || 1) + (l.start ?? 0));
  const back = read.filter((x) => x.raw !== undefined && x.def.kind !== 'path' && x.path !== 'text.text' && (x.keys.length > 0 || isExpr(x.raw) || JSON.stringify(x.value) !== JSON.stringify(x.def.def)));
  const keyed: KeyControl | null = moving.length
    ? {
        state: !times.length ? 'none' : every ? 'on' : 'off',
        onToggle: () =>
          ed.commit(
            every
              ? moving.map((x) => ({ op: 'unkey' as const, layer: layerId, path: x.path, t: x.here!.t }))
              : moving.filter((x) => !x.here).map((x) => ({ op: 'key' as const, layer: layerId, path: x.path, t: at, v: x.value })),
          ),
        onPrev: Number.isFinite(past) ? () => go(past) : null,
        onNext: Number.isFinite(next) ? () => go(next) : null,
      }
    : null;
  return (
    <RowTail
      label={label}
      keyed={keyed}
      changed={back.length > 0}
      onReset={() => ed.commit(back.map((x) => ({ op: 'set' as const, layer: layerId, path: x.path, value: startValue(x.base, x.def) })))}
      resetTip={`Everything in ${label} back to how it starts, with no keyframes`}
    />
  );
};
/** A section of the Inspector whose head has ◆ and ↺ for all the rows in it. */
const Group: React.FC<React.ComponentProps<typeof PlainGroup>> = (props) => <PlainGroup {...props} tail={props.tail ?? <SectionTail label={props.label} rows={rowsIn(props.children)} />} />;

/** One effect, mask or animator inside a section: its own head, with ◆ and ↺ for its rows, in the same two columns. */
const Part: React.FC<{ label: string; name?: React.ReactNode; left?: React.ReactNode; right?: React.ReactNode; onDelete: () => void; children: React.ReactNode }> = ({ label, name, left, right, onDelete, children }) => (
  <div className="ms-part">
    <div className="ms-part-head">
      {left}
      {name ?? <span className="flex-1 truncate">{label}</span>}
      {right}
      <button type="button" title={`Delete ${label}`} aria-label={`Delete ${label}`} onClick={onDelete} className="ms-prop-tool">
        <Trash2 />
      </button>
      <SectionTail label={label} rows={rowsIn(children)} />
    </div>
    {children}
  </div>
);

const Filmstrip = React.memo(({ src }: { src: string }) => <div className="ms-film" style={{ backgroundImage: 'url(' + src + ')' }} />);
// ---- The editor -----------------------------------------------------------------

/** A second at which a title stands with everything in: after its last way in, before its first way out. */
const restMoment = (comp: Comp): number => {
  const times = [...new Set(comp.layers.flatMap((l) => layerKeyTimes(l)))].filter((x) => x > 0 && x < comp.duration).sort((a, b) => a - b);
  const marks = [0, ...times, comp.duration];
  // The longest stretch in which nothing starts or stops, a little way into it; not the empty one before the start.
  let best = [0, comp.duration];
  for (let n = 1; n < marks.length; n++) if (n > 1 || !times.length) if (marks[n] - marks[n - 1] > best[1] - best[0] || best[1] - best[0] === comp.duration) best = [marks[n - 1], marks[n]];
  const x = times.length ? best[0] + (best[1] - best[0]) * 0.4 : Math.min(1.5, comp.duration * 0.5);
  return Math.round(Math.max(x, Math.min(1.5, comp.duration * 0.5)) * comp.fps) / comp.fps;
};
/** Every setting of a layer that moves by keyframes. */
const keyedIn = (l: Layer): { path: string; keys: Key<unknown>[]; even?: boolean }[] => {
  const out: { path: string; keys: Key<unknown>[]; even?: boolean }[] = [];
  const walk = (o: unknown, base: string) => {
    if (!o || typeof o !== 'object') return;
    if (isKeyed(o as never) || (isExpr(o as never) && (o as { k?: unknown[] }).k)) {
      out.push({ path: base, keys: sortKeys((o as { k: Key<unknown>[] }).k), ...((o as { even?: boolean }).even ? { even: true } : {}) });
      return;
    }
    for (const [name, v] of Object.entries(o as Record<string, unknown>)) if (name !== 'made' && name !== 'image' && name !== 'animations') walk(v, base ? `${base}.${name}` : name);
  };
  walk(l, '');
  return out;
};
/** A step in words, for the history: "Scale · Box". */
const saidStep = (ops: CompOp[], comp: Comp): string => {
  const o = ops[0];
  const nameOf = (id: string) => { const l = comp.layers.find((x) => x.id === id || x.name === id); return l?.name || (l ? nice(l.type) : id); };
  const more = ops.length > 1 ? ` + ${ops.length - 1}` : '';
  switch (o.op) {
    case 'set':
    case 'key':
    case 'expr':
    case 'way': {
      const l = comp.layers.find((x) => x.id === o.layer);
      return `${o.op === 'way' ? 'Path' : nicePath(o.path, l)}${o.op === 'key' ? ' keyframe' : o.op === 'expr' ? ' expression' : ''} · ${nameOf(o.layer)}${more}`;
    }
    case 'unkey':
      return `Keyframe off · ${nameOf(o.layer)}${more}`;
    case 'moveKey':
      return `Keyframe moved · ${nameOf(o.layer)}`;
    case 'addLayer':
      return `Added ${o.layer.name || nice(o.layer.type)}${more}`;
    case 'removeLayer':
      return `Deleted ${nameOf(o.layer)}${more}`;
    case 'moveLayer':
      return `Order · ${nameOf(o.layer)}`;
    case 'duplicate':
      return `Copied ${nameOf(o.layer)}${more}`;
    case 'stagger':
      return 'One after another';
    case 'speed':
      return `Speed ${Math.round(o.by)}%`;
    case 'sameMotion':
      return `Same motion as ${nameOf(o.as)}`;
    case 'asset':
      return ops[1] ? saidStep(ops.slice(1), comp) : 'Nested';
    case 'settings':
      return 'In Video edit';
    case 'setting':
      return `In Video edit · ${comp.controls?.find((c) => c.id === o.name)?.label ?? o.name}`;
    case 'comp':
      return `This motion · ${Object.keys(o.set ?? {}).map(nice).join(', ')}`;
  }
};
/** The comp seconds its keyframes stand at, each once. */
const layerKeyTimes = (l: Layer): number[] => [...new Set(keyedIn(l).flatMap(({ keys }) => keys.map((k) => Math.round((k.t * (l.stretch || 1) + (l.start ?? 0)) * 1000) / 1000)))].sort((a, b) => a - b);
/** Whether an expression moves anything in it. */
const hasExpression = (o: unknown): boolean => Boolean(o) && typeof o === 'object' && (isExpr(o as never) || Object.entries(o as object).some(([name, v]) => (name === 'amount' && typeof v === 'string') || (name !== 'made' && name !== 'image' && hasExpression(v))));

export interface Backdrop {
  url: string;
  /** The video's second at this motion's start. */
  at: number;
  box: { left: number; top: number; width: number; height: number };
  /** The part of the video the frame keeps (9:16 of a wide one), in shares of it. */
  crop?: { left: number; top: number; width: number; height: number };
}
/** The video under the title, at the same moment; silent. */
const BehindVideo: React.FC<{ backdrop: Backdrop; t: number; playing: boolean }> = ({ backdrop, t, playing }) => {
  const el = useRef<HTMLVideoElement>(null);
  const at = backdrop.at + t;
  useEffect(() => {
    const v = el.current;
    if (!v) return;
    if (!playing) {
      v.pause();
      if (Math.abs(v.currentTime - at) > 0.02) v.currentTime = at;
      return;
    }
    if (Math.abs(v.currentTime - at) > 0.2) v.currentTime = at;
    if (v.paused) void v.play().catch(() => undefined);
  }, [at, playing, backdrop.url]);
  const pct = (n: number) => n * 100 + '%';
  const { box, crop } = backdrop;
  return (
    <div aria-hidden="true" className="absolute inset-0 overflow-hidden rounded bg-black">
      <div className="absolute overflow-hidden" style={{ left: pct(box.left), top: pct(box.top), width: pct(box.width), height: pct(box.height) }}>
        <video
          ref={el}
          src={backdrop.url}
          muted
          playsInline
          preload="auto"
          className="absolute max-w-none object-fill"
          onLoadedMetadata={(e) => (e.currentTarget.currentTime = at)}
          style={crop ? { width: pct(1 / crop.width), height: pct(1 / crop.height), left: pct(-crop.left / crop.width), top: pct(-crop.top / crop.height) } : { width: '100%', height: '100%', left: 0, top: 0 }}
        />
      </div>
    </div>
  );
};

/** What one node gives: its layer alone up to it, everything under and with it for a Merge, or the whole picture. */
export const upToNode = (comp: Comp, node: { layer?: string; kind: NodeKind; effect?: number } | null): Comp => {
  const at = comp.layers.findIndex((l) => l.id === node?.layer);
  if (!node || node.kind === 'out' || at < 0) return comp;
  // What it hangs on comes along, unseen: without its parents it would stand somewhere else.
  const holds = new Set<string>();
  for (let up = comp.layers[at].parent; up && !holds.has(up); up = comp.layers.find((l) => l.id === up)?.parent) holds.add(up);
  const cameras = comp.layers.flatMap((l, k): Layer[] =>
    k === at ? [] : l.type === 'camera' || l.type === 'null' ? [l] : holds.has(l.id) ? [{ id: l.id, type: 'null', transform: l.transform, parent: l.parent, in: l.in, out: l.out, start: l.start, stretch: l.stretch, orient: l.orient, orientAngle: l.orientAngle, moves: l.moves, ...(l.solid || l.image ? { transform: { anchor: [(l.solid ?? l.image)!.w / 2, (l.solid ?? l.image)!.h / 2], ...l.transform } } : {}) }] : [],
  );
  if (node.kind === 'merge') return { ...comp, flow: undefined, layers: [...comp.layers.slice(at), ...cameras.filter((l) => comp.layers.findIndex((x) => x.id === l.id) < at)] };
  const l = comp.layers[at];
  if (l.type === 'adjustment') return { ...comp, flow: undefined, layers: [{ ...l, effects: (l.effects ?? []).slice(0, node.kind === 'effect' ? node.effect! + 1 : 0) }, ...comp.layers.slice(at + 1), ...cameras.filter((x) => comp.layers.indexOf(x) < at)] };
  return {
    ...comp,
    flow: undefined,
    layers: [{ ...l, hidden: false, matte: undefined, effects: node.kind === 'effect' ? (l.effects ?? []).slice(0, node.effect! + 1) : [], ...(node.kind === 'source' ? { skipTransform: true } : {}) }, ...cameras],
  };
};
/** The left viewer, as the Fusion page's: the picture at the picked node, beside the finished one. */
const NodeView: React.FC<{ comp: Comp; t: number; name: string; onClose: () => void }> = ({ comp, t, name, onClose }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 320, h: 180 });
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setRoom({ w: e.contentRect.width - 16, h: e.contentRect.height - 16 }));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const w = Math.max(60, Math.round(Math.min(room.w, (room.h * comp.w) / comp.h)));
  const h = Math.round((w * comp.h) / comp.w);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    renderComp(ctx, comp, t, w, h);
  }, [comp, t, w, h]);
  return (
    <section aria-label="Node viewer" className="ms-nodeview">
      <div className="vphead ms-head-bar">
        <b>Node</b>
        <span className="flex-1 min-w-0 px-2 truncate text-[11px] text-slate-300">{name}</span>
        <button type="button" title="Close the second viewer" aria-label="Close the second viewer" onClick={onClose} className="w-6 h-6 grid place-items-center text-slate-300 cursor-default">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div ref={box} className="ms-stage flex-1 min-h-0 min-w-0 overflow-hidden grid place-items-center">
        <canvas ref={canvas} width={w} height={h} style={{ width: w, height: h }} className="ms-check ms-picture" />
      </div>
    </section>
  );
};

type LeftView = 'Nodes' | 'Color';
type RightView = 'Keyframes' | 'Spline';
type Tab = 'Text' | 'Shape' | 'Layer' | '3D' | 'Effects' | 'Motion';
type Kinds = '3D' | 'Titles' | 'Mine' | 'Particles' | 'Lighting' | 'Effects' | 'Audio' | 'Media';
const KINDS: { id: Kinds; label: string; icon: React.ComponentType<{ className?: string }>; hint: string }[] = [
  { id: '3D', label: '3D text', icon: Box, hint: 'gold, glass, marble, wood and other finishes for the picked text' },
  { id: 'Titles', label: 'Titles', icon: TitlesIcon, hint: 'ready 3D, animated and glitch titles' },
  { id: 'Mine', label: 'Mine', icon: Bookmark, hint: 'titles you kept in My animations' },
  { id: 'Particles', label: 'Particles', icon: Droplet, hint: 'confetti, fire, smoke, sparks, water' },
  { id: 'Lighting', label: 'Lighting', icon: Sun, hint: 'a light on the picked layer' },
  { id: 'Effects', label: 'Effects', icon: EffectsIcon, hint: 'blur, glow, wipes and more, for the picked layer' },
  { id: 'Audio', label: 'Audio', icon: AudioIcon, hint: 'a soundtrack, and movement that follows a sound' },
  { id: 'Media', label: 'Media', icon: MediaIcon, hint: 'videos, pictures and 3D models of your own, and the layers here' },
];
const LAYER_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  text: Type, shape: Shapes, solid: Square, image: ImageIcon, model: Box, camera: Camera, null: Circle, adjustment: Palette, precomp: GroupIcon,
};
const ADD_ICONS: Record<string, React.ComponentType<{ className?: string }>> = { Text: Type, Particles: Droplet, Rectangle: Square, Ellipse: Circle, Star, Line: Minus, Solid: PaintBucket, Null: Crosshair, Camera, Adjustment: Palette };
const ADD_NAMES: Record<string, string> = { Solid: 'Background (one colour)', Null: 'Null (to move others with)', Adjustment: 'Adjustment (effects on everything under it)' };
const RAIL = 60;
/** The heads left of the layers' lanes. */
const HEADS = 212;

export const CompEditor: React.FC<{
  comp: Comp;
  onChange: (c: Comp) => void;
  onClose: () => void;
  words?: string;
  title?: string;
  /** Where the way back goes, in its button: Video edit, or the motion a nested one is in. */
  back?: string;
  /** One nested in another motion. */
  inside?: boolean;
  /** The video this title stands over, shown behind it: its place round the comp's picture, in shares of it. */
  backdrop?: Backdrop;
  /** A new title, nothing made in it yet: opens on the ready titles, and one clicked takes its place. */
  fresh?: boolean;
  /** What the project sounds like, and where on its timeline this lies: for layers that follow the music and the words. */
  sound?: ProjectSound | null;
  from?: number;
  length?: number;
  /** The playhead, in this title's own seconds. */
  at?: number;
}> = ({ comp, onChange, onClose, words, title, back = 'Video edit', inside = false, backdrop, fresh = false, sound: heardHere = null, from: clipStart = 0, length: clipLength, at }) => {
  const [behind, setBehind] = useState(true);
  const shownBehind = behind && backdrop ? backdrop : null;
  /** The moment to open on: the playhead's when it is over this title, else one where the title stands. */
  const [opened] = useState(() => (at !== undefined && at > 0.1 && at < comp.duration ? { t: at, posed: false } : { t: fresh ? 0 : restMoment(comp), posed: !fresh }));
  const [t, setT] = useState(opened.t);
  /** Still on the moment it opened on: Play starts at the beginning. */
  const posed = useRef(opened.posed);
  const [playing, setPlaying] = useState(false);
  const [sel, setSel] = useState<string | null>(comp.layers[0]?.id ?? null);
  const [selProp, setSelProp] = useState<{ base: string; path: string; t?: number } | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({
    transform: true,
    text: true,
    animators: true,
    effects: true,
    masks: true,
  });
  const [note, setNote] = useState('');
  const [history, setHistory] = useState<Comp[]>([]);

  const [future, redoStack] = useState<Comp[]>([]);
  // As the Fusion page: the nodes at the left, the keyframes (or their curves) at the right; either can be put away.
  const [leftView, setLeftView] = useState<LeftView | null>(() => (innerWidth >= 1180 ? 'Nodes' : null)),
    [rightView, setRightView] = useState<RightView | null>('Keyframes'),
    [split2, setSplit2] = useState(0.46),
    [wholeGraph, setWholeGraph] = useState(Boolean(comp.flow));
  /** A second viewer at the left for the picked node, kept for next time. */
  const [twoViews, setTwoViews] = useState(() => {
    try {
      const kept = localStorage.getItem('dhvani.motion.twoViews');
      return kept ? kept === '1' : innerWidth >= 1700;
    } catch {
      return false;
    }
  });
  const flipViews = () => {
    setTwoViews(!twoViews);
    try {
      localStorage.setItem('dhvani.motion.twoViews', twoViews ? '0' : '1');
    } catch {
      // Kept for this window only.
    }
  };
  const [viewed, setViewed] = useState<{ layer?: string; kind: NodeKind; effect?: number } | null>(null);
  const [cinema, full] = useState(false),
    [left, showLeft] = useState(true),
    [right, showRight] = useState(true);
  const [leftW, LW] = useState(clamp(innerWidth * 0.215, 270, 330)),
    [rightW, RW] = useState(clamp(innerWidth * 0.26, 320, 400)),
    [height, H] = useState(clamp(innerHeight * 0.36, 210, 360));
  /** The Inspector down beside the timeline too, as Video edit's Full height. */
  const [tall, setTall] = useState(false);
  const [hist, showHist] = useState(false),
    [shortcuts, help] = useState(false),
    [guides, guide] = useState(false);
  const [menu, setMenu] = useState<{ kind: 'tools' | 'save' | 'layer'; x: number; y: number } | null>(null);
  /** The name being typed for "Keep in My animations" (the desktop app has no window.prompt). */
  const [naming, setNaming] = useState<string | null>(null);
  const [expanded, expand] = useState(false),
    [showHandles, handle] = useState(true);
  const [zoom, Z] = useState(1),
    [timelineZoom, TZ] = useState(1);
  const barHeight = useAppBarHeight();
  /** The Library gives way first when the window gets narrow: the picture keeps room for its own buttons. */
  const viewNode = viewed && (viewed.kind === 'out' || comp.layers.some((l) => l.id === viewed.layer)) ? viewed : sel ? { layer: sel, kind: 'transform' as const } : null;
  const nodeComp = useMemo(() => (twoViews ? upToNode(comp, viewNode) : comp), [twoViews, comp, viewNode?.layer, viewNode?.kind, viewNode?.effect]); // eslint-disable-line react-hooks/exhaustive-deps
  const nodeName = (() => {
    const l = comp.layers.find((x) => x.id === viewNode?.layer);
    if (!l) return 'MediaOut';
    const name = l.name || nice(l.type);
    const e = viewNode?.kind === 'effect' ? l.effects?.[viewNode.effect!] : undefined;
    return e ? `${name} · ${effectName(e)}` : viewNode?.kind === 'merge' ? `${name} · Merge` : viewNode?.kind === 'transform' ? `${name} · Transform` : name;
  })();
  const libWidth = left ? clamp(leftW, 250, Math.max(250, innerWidth - (right ? rightW : 0) - 420)) : RAIL;
  const markers = comp.markers ?? [],
    mark = (fn: (prev: number[]) => number[]) => commit([{ op: 'comp', set: { markers: fn(markers) } }]),
    [tabPicked, setTab] = useState<Tab>('Text');
  const lastEdit = useRef({ on: '', at: 0 });
  /** What was done to each comp the history holds, in words. */
  const done = useRef(new WeakMap<Comp, string>());
  const remember = (what = 'Moved on the picture') => {
    lastEdit.current = { on: '', at: 0 };
    done.current.set(comp, what);
    setHistory((h) => [...h.slice(-49), comp]);
    redoStack([]);
  };
  const selectLayer = (id: string | null) => {
    setViewed(null);
    setSel(id);
    setSelection([]);
    setSelProp(null);
    showHist(false);
  };
  const restore = (c: Comp) => {
    setPlaying(false);
    onChange(c);
    selectLayer(c.layers.find((x) => x.id === sel)?.id ?? c.layers[0]?.id ?? null);
    setT(Math.min(t, c.duration));
  };
  const redo = () => {
    if (future.length) {
      setHistory((h) => [...h, comp]);
      redoStack(future.slice(1));
      restore(future[0]);
    }
  };
  const seek = (x: number) => {
    posed.current = false;
    setPlaying(false);
    setT(clamp(Math.round(x * comp.fps) / comp.fps, 0, comp.duration));
  };
  const toggle = () => {
    // At the end (its last frame), or on the still it opened with: from the start.
    if (!playing && (posed.current || t >= comp.duration - 1.5 / comp.fps)) setT(0);
    posed.current = false;
    setPlaying(!playing);
  };
  const scrub = (e: React.PointerEvent) => {
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left - LANE_PAD;
    seek((x / spanW) * comp.duration);
    drag(e, (dx) => seek(((x + dx) / spanW) * comp.duration));
  };
  const canvas = useRef<HTMLCanvasElement>(null);
  const errors = useRef(new Set<string>());
  const layer = comp.layers.find((l) => l.id === sel) ?? null;

  const commit = useCallback(
    (ops: CompOp[]) => {
      try {
        if (!ops.length) return;
        const made = applyOps(comp, ops);
        const next = heardHere ? tuneComp(made, clipStart, clipLength ?? made.duration, heardHere) : made;

        if (
          ops.some(
            (o) =>
              ('layer' in o && typeof o.layer === 'string' ? [o.layer] : 'layers' in o && Array.isArray(o.layers) ? o.layers : []).some((id) => comp.layers.find((l) => l.id === id)?.locked) &&
              !(o.op === 'set' && ['locked', 'hidden'].includes(o.path)),
          )
        )
          throw new Error('Unlock this layer to edit');
        // One drag or one word typed is one Undo, not one for every step of it.
        const one = ops.length === 1 ? ops[0] : null;
        // A keyframe pulled along its curve: its time and its value, one Undo for the whole pull.
        const pulled = ops.length > 1 && ops.every((o) => (o.op === 'key' || o.op === 'moveKey') && o.layer === (ops[0] as { layer: string }).layer && o.path === (ops[0] as { path: string }).path) ? (ops[0] as { layer: string; path: string }) : null;
        const on = pulled ? `${pulled.layer} ${pulled.path}` :
          one?.op === 'key' || (one?.op === 'set' && typeof one.value !== 'boolean') ? `${one.layer} ${one.path}` : one?.op === 'moveKey' ? `${one.layer} ${one.path}` : one?.op === 'stagger' || one?.op === 'speed' ? `${one.op} ${one.layers?.join()}` : '';
        const now = performance.now();
        if (on && lastEdit.current.on === on && now - lastEdit.current.at < 700) redoStack([]);
        else remember(saidStep(ops, comp));
        lastEdit.current = { on, at: now };
        onChange(next);
        setNote('');
      } catch (e) {
        setNote(e instanceof Error ? e.message : String(e));
      }
    },
    [comp, onChange, heardHere, clipStart, clipLength],
  );
  const undo = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));

    redoStack((f) => [comp, ...f]);
    restore(prev);
  };

  const [space, setSpace] = useState({ w: 720, h: 405 });
  const [exporting, setExporting] = useState<AbortController | null>(null);
  const startExport = async (format: string) => {
    if (!format || exporting) return;
    const controller = new AbortController();
    setExporting(controller);
    setPlaying(false);
    try {
      const { exportMotion } = await import('../services/comp/export.ts');
      setNote(await exportMotion(comp, format, setNote, controller.signal, t));
    } catch (error) {
      setNote(controller.signal.aborted ? 'Export cancelled' : String(error));
    } finally {
      setExporting(null);
    }
  };
  useEffect(() => () => exporting?.abort(), [exporting]);
  const [loaded, setLoaded] = useState(0);
  const [proxy, setProxy] = useState(1);
  const [warm,setWarm]=useState(false)
  const cacheStatus=useRef<HTMLSpanElement>(null)
  const tile=useRef<HTMLCanvasElement|null>(null)
  function paintGrid(ctx:CanvasRenderingContext2D,w:number,h:number){
    if(!tile.current){
      const grid=document.createElement('canvas')
      grid.width=grid.height=32
      const brush=grid.getContext('2d')!
      brush.fillStyle='#141518';brush.fillRect(0,0,32,32)
      brush.fillStyle='#1a1b1f';brush.fillRect(16,0,16,16);brush.fillRect(0,16,16,16)
      tile.current=grid
    }
    if(shownBehind)return ctx.clearRect(0,0,w,h)
    ctx.fillStyle=ctx.createPattern(tile.current,'repeat')!
    ctx.fillRect(0,0,w,h)
  }
  const ram = useRef(new Map<number, HTMLCanvasElement>());
  useEffect(() => {
    ram.current.clear();
  }, [comp, loaded, space.w, space.h, proxy, zoom, Boolean(shownBehind)]);
  const [onion, setOnion] = useState(false);

  const [snap, setSnap] = useState(false);
  const [nested, setNested] = useState<string | null>(null);
  const [maskIndex, setMaskIndex] = useState(-1);
  const [pen, setPen] = useState<[number, number][] | null>(null);
  const copied = useRef<{ path: string; key: Key<unknown> } | null>(null);
  const footage = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (t > comp.duration) setT(comp.duration);
  }, [comp.duration, t]);
  const [monitor, setMonitor] = useState(false);
  const audioPreview = useRef<HTMLAudioElement | null>(null);
  const linked = useMemo(() => hasClip(comp), [comp]);
  const referenceInput = useRef<HTMLInputElement>(null);
  const linkedInput = useRef<HTMLInputElement>(null);
  const sound = useRef<HTMLInputElement>(null);
  const latest = useRef(comp);
  latest.current = comp;

  const addMusic = async (source: File | string) => {
    try {
      const { soundtrack } = await import('../services/comp/music.ts');
      const { keys, track } = await soundtrack(comp, source);
      if (latest.current !== comp) throw new Error('Composition changed. Import again.');
      const beats = beatsOf(keys, comp.fps);
      const ops: CompOp[] = [{ op: 'comp', set: { soundtrack: track } }];
      if (layer && !layer.locked)
        ops.push(
          { op: 'set', layer: layer.id, path: 'audioLevel', value: { k: keys } },
          { op: 'set', layer: layer.id, path: 'beat', value: beats.length ? { k: beats } : 0 },
        );
      commit(ops);
      setMonitor(true);
      setNote(typeof source === 'string' ? 'Soundtrack added' : 'Audio saved in this profile. Templates reference this copy.');
    } catch (e) {
      setNote(String(e));
    }
  };
  const importMedia = async (files: File[], audio: boolean) => {
    if (!files.length) return;
    try {
      if (audio) {
        if (!layer) throw new Error('Select a layer for the audio keys.');
        await addMusic(files[0]);
      } else {
        const svg = files.length === 1 && (files[0].type === 'image/svg+xml' || /\.svg$/i.test(files[0].name)) ? files[0] : null;
        const drawing = svg ? svgToLayers(await svg.text(), { size: [comp.w * 0.6, comp.h * 0.6], at: [comp.w / 2, comp.h / 2], name: svg.name.replace(/\.svg$/i, '') }) : null;
        if (svg && drawing) {
          if (latest.current !== comp) throw new Error('Comp changed. Import again.');
          // Top first, each over the last: put in from the bottom up they lie as drawn.
          commit([...drawing.layers].reverse().map((l) => ({ op: 'addLayer', layer: l })));
          // The one that carries the whole drawing: moved and sized first, its parts after.
          selectLayer(drawing.layers[drawing.layers.length - 1].id);
          setCameIn({ name: svg.name, ids: drawing.layers.map((l) => l.id), parts: drawing.parts, left: drawing.left, file: svg });
          return;
        }
        const models = files.filter(isModelFile);
        if (models.length) {
          setNote(`Reading ${models[0].name}`);
          const made = await Promise.all(models.map(async (f, n) => ({ ...modelLayer(await modelFrom(f, setNote), comp), id: `model${Date.now().toString(36)}${n}` })));
          if (latest.current !== comp) throw new Error('Comp changed. Import again.');
          commit(made.map((l) => ({ op: 'addLayer', layer: l })));
          selectLayer(made[made.length - 1].id);
          setTab('Shape');
          setNote('');
          return;
        }
        const media = await importFootage(files, comp, setNote);
        if (latest.current !== comp) throw new Error('Comp changed. Import again.');
        commit([{ op: 'addLayer', layer: media }]);
        selectLayer(media.id);
      }
    } catch (error) {
      setNote(error instanceof Error ? error.message : String(error));
    }
  };
  /** An SVG that has just come in as layers, for the line that says so. */
  const [cameIn, setCameIn] = useState<{ name: string; ids: string[]; parts: number; left: string[]; file: File } | null>(null);
  const newest = cameIn && comp.layers.some((l) => cameIn.ids.includes(l.id)) ? cameIn : null;
  /** The drawing as one picture in the place of its layers. */
  const asOnePicture = async () => {
    if (!newest) return;
    try {
      const media = await importFootage([newest.file], comp, setNote);
      if (latest.current !== comp) return;
      commit([...newest.ids.filter((id) => comp.layers.some((l) => l.id === id)).map((layer) => ({ op: 'removeLayer' as const, layer })), { op: 'addLayer', layer: media }]);
      selectLayer(media.id);
      setCameIn(null);
    } catch (error) {
      setNote(error instanceof Error ? error.message : String(error));
    }
  };

  useEffect(() => {
    if (!comp.soundtrack) return;
    let active = true;
    import('../services/comp/music.ts')
      .then((m) => m.musicFile(comp))
      .then((f) => {
        if (active) audioPreview.current = new Audio(URL.createObjectURL(f));
      })
      .catch((e) => {
        if (active) setNote(String(e));
      });
    return () => {
      active = false;
      if (audioPreview.current) {
        audioPreview.current.pause();
        URL.revokeObjectURL(audioPreview.current.src);
        audioPreview.current = null;
      }
    };
  }, [comp.soundtrack?.id]);
  const [canHear, setCanHear] = useState(false);
  const hasSound = Boolean(heardHere && soundUnder(heardHere, clipStart, clipStart + comp.duration));
  useEffect(() => {
    // The project's own music and voice under this title, mixed only once it is asked for.
    if (comp.soundtrack || !monitor || !heardHere || !hasSound) return;
    let active = true;
    let url = '';
    void import('../services/comp/music.ts')
      .then((m) => m.mixUnder(heardHere, clipStart, clipStart + comp.duration))
      .then((f) => {
        if (!active || !f) return;
        url = URL.createObjectURL(f);
        audioPreview.current = new Audio(url);
        setCanHear((x) => !x);
      })
      .catch((e) => active && setNote(e instanceof Error ? e.message : String(e)));
    return () => {
      active = false;
      if (url && audioPreview.current?.src === url) {
        audioPreview.current.pause();
        audioPreview.current = null;
      }
      if (url) URL.revokeObjectURL(url);
    };
  }, [comp.soundtrack?.id, monitor, heardHere, hasSound, clipStart, comp.duration]);

  useEffect(() => () => playClips(comp, 0, false, false), [comp]);
  const [decoded, setDecoded] = useState(0);
  useEffect(() => {
    if (linked && !nested) {
      playClips(comp, t, playing && !exporting, monitor);
      if (!playing && !exporting) {
        let active = true;
        void prepareClips(comp, t)
          .then(() => {
            if (active) setDecoded((n) => n + 1);
          })
          .catch((e) => {
            if (active) setNote(String(e));
          });
        return () => {
          active = false;
        };
      }
    }
  }, [comp, t, playing, monitor, linked, exporting, loaded, nested]);
  useEffect(() => {
    const v = audioPreview.current;
    if (!v) return;
    if (playing && monitor && !exporting && !comp.soundtrack?.muted && !nested) {
      if (Math.abs(v.currentTime - t) > 0.1) v.currentTime = t;
      if (v.paused && !v.ended) void v.play().catch(() => setMonitor(false));
    } else v.pause();
  }, [playing, monitor, t, exporting, comp.soundtrack?.muted, nested, canHear]);

  // Draw.
  useEffect(() => {
    let active = true;
    void compReady(comp)
      .then(() => {
        if (active) setLoaded((n) => n + 1);
      })
      .catch((error) => {
        if (active) setNote(String(error));
      });
    return () => {
      active = false;
    };
  }, [comp]);
  useEffect(() => {
    const c = canvas.current;
    if (!c || (linked && exporting)) return;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    const frame = Math.floor(t * comp.fps);
    const cached = playing && !linked && ram.current.get(frame);
    if(cached && cached.width===c.width && cached.height===c.height){
      ctx.drawImage(cached,0,0)
      return
    }
    paintGrid(ctx,c.width,c.height)
    errors.current = new Set();
    if (onion && !playing && !linked) {
      ctx.globalAlpha = 0.23;
      for (const at of [t - 1 / comp.fps, t + 1 / comp.fps]) {
        if (at >= 0 && at < comp.duration) renderComp(ctx, comp, at, c.width, c.height);
      }
      ctx.globalAlpha = 1;
    }
    {
      renderComp(ctx, comp, playing ? frame / comp.fps : t, c.width, c.height, { errors: errors.current });
      if (playing && !linked && !errors.current.size && c.width * c.height <= 16000000) {
        const copy = document.createElement('canvas');
        copy.width = c.width;
        copy.height = c.height;
        copy.getContext('2d')!.drawImage(c, 0, 0);
        ram.current.set(frame, copy);
        while (ram.current.size * c.width * c.height * 4 > 64 * 1024 * 1024) ram.current.delete(ram.current.keys().next().value!);
      }
    }
  }, [comp, t, loaded, onion, playing, proxy, space.w, space.h, decoded, linked, nested, exporting, zoom, Boolean(shownBehind)]);
  useEffect(()=>{
    const screen=canvas.current
    if(!warm||!screen||playing||linked||exporting||!window.requestIdleCallback)return
    const {width:w,height:h}=screen
    if(!w||!h)return
    const capacity=Math.min(180,Math.floor(64*1024*1024/(4*w*h)))
    let frame=Math.floor(t*comp.fps)
    const end=Math.min(frame+capacity,Math.ceil(comp.duration*comp.fps))
    let request=0
    const next=()=>{
      if(document.hidden||screen.width!==w||screen.height!==h)return
      while(frame<end&&ram.current.has(frame))frame++
      if(frame>=end)return
      const copy=document.createElement('canvas')
      copy.width=w;copy.height=h
      const ctx=copy.getContext('2d')!
      paintGrid(ctx,w,h)
      const issues=new Set<string>()
      renderComp(ctx,comp,frame/comp.fps,w,h,{errors:issues})
      if(issues.size)return
      ram.current.set(frame++,copy)
      while(ram.current.size>capacity)ram.current.delete(ram.current.keys().next().value!)
      if(cacheStatus.current)cacheStatus.current.textContent=ram.current.size+' frames'
      if(frame<end)request=window.requestIdleCallback(next)
    }
    const timer=setTimeout(()=>{request=window.requestIdleCallback(next)},350)
    return ()=>{clearTimeout(timer);window.cancelIdleCallback(request)}
  },[warm,comp,t,loaded,playing,proxy,space.w,space.h,linked,nested,exporting,zoom])
  useEffect(() => {
    if (!playing) return;
    let raf = 0;

    const origin = performance.now() - t * 1000;
    const step = (now: number) => {
      const x = (now - origin) / 1000;
      if (x >= comp.duration && !comp.loop) {
        setPlaying(false);
        setT(Math.max(0, comp.duration - 1 / comp.fps));
        return;
      }
      setT(x % comp.duration);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, comp.duration, comp.loop]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (nested) return;
      // A slider or a tick just used keeps the arrows and nothing else: Space plays, as anywhere here.
      const quiet = e.target instanceof HTMLInputElement && /^(range|checkbox|color)$/.test(e.target.type) && !/^(Arrow|Home|End|Page|Tab|Enter)/.test(e.key);
      if (!quiet && (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement)) {
        if (e.key === 'Escape') e.target.blur();
        return;
      }
      const ctrl = e.ctrlKey || e.metaKey;
      if (menu) return;
      if (e.key === 'Escape' && (cinema || shortcuts || naming !== null)) {
        full(false);
        help(false);
        setNaming(null);
        return;
      }
      if (ctrl && ['d', 's', 'z', 'y'].includes(e.key.toLowerCase())) {
        e.preventDefault();
        e.stopImmediatePropagation();
        // Read without its case: with Caps Lock on, Ctrl+D came out as Undo.
        const letter = e.key.toLowerCase();
        if (letter === 's') void startExport('template');
        else if (letter === 'd') {
          commit(selected.map((l) => ({ op: 'duplicate', layer: l.id })));
        } else if (letter === 'y' || e.shiftKey) redo();
        else undo();
        return;
      }
      if (!ctrl && (e.key === 'Delete' || e.key === 'Backspace') && layer && !layer.locked) {
        e.preventDefault();
        // The keyframe that is picked, before the layer it is on.
        if (selProp?.t !== undefined && selectedKeys.some((q) => Math.abs(q.t - selProp.t!) < 1e-6)) {
          commit([{ op: 'unkey', layer: layer.id, path: selProp.path, t: selProp.t }]);
          setSelProp({ base: '', path: selProp.path });
          return;
        }
        if (e.key === 'Backspace') return;
        const gone = selected.filter((l) => !l.locked);
        commit(gone.map((l) => ({ op: 'removeLayer', layer: l.id })));
        selectLayer(comp.layers.find((x) => !gone.includes(x))?.id ?? null);
        return;
      }
      if (!ctrl && e.key === 'f') full(!cinema);
      if (!ctrl && e.key === 'b') split();
      if (!ctrl && e.key === 'm') marker();
      if (!ctrl && e.key === 'k') keyAt();
      if (e.key === 'Escape' && pen) {
        setPen(null);
        return;
      }
      if (layer && selProp && graphKey && e.key === 'F9') {
        e.preventDefault();
        setEase(EASES.easyEase);
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        if (e.key === 'c' && graphKey && selProp) {
          copied.current = { path: selProp.path, key: graphKey };
          e.preventDefault();
          return;
        }
        if (e.key === 'v' && copied.current && layer) {
          const { path, key } = copied.current;
          e.preventDefault();
          commit([{ op: 'key', layer: layer.id, path, t: lt(layer), v: key.v, e: key.e, i: key.i, o: key.o, turn: key.turn }]);
          return;
        }
      }
      if (e.key === ' ') {
        e.preventDefault();
        toggle();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'z') undo();
      else if (e.key === 'Home') seek(0);
      else if (e.key === 'End') seek(comp.duration - 1 / comp.fps);
      else if (e.key === 'ArrowRight') setT((x) => Math.min(comp.duration, x + 1 / comp.fps));
      else if (e.key === 'ArrowLeft') setT((x) => Math.max(0, x - 1 / comp.fps));
      else if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  useEffect(() => {
    window.addEventListener(CLOSE_MOTION_EVENT, onClose);
    return () => window.removeEventListener(CLOSE_MOTION_EVENT, onClose);
  });

  // The layer's own time at the playhead (its keys are in it).
  const lt = (l: Layer | null) => (l ? (t - (l.start ?? 0)) / (l.stretch || 1) : t);

  const ed: Ed = { comp, commit, lt, setT, selProp, setSelProp, setNote, inside };

  // Picture handles: drag the selected layer's anchor to move it.
  const handles = useMemo(() => (layer && layer.type !== 'camera' ? layerHandles(comp, layer.id, t) : null), [comp, layer, t]);
  /** What the picked layer hangs on, where it is now: its way is drawn in there. */
  const hungOn = useMemo(() => (layer?.parent ? (layerHandles(comp, layer.parent, t)?.matrix ?? null) : null), [comp, layer?.parent, t]);
  const dragging = useRef<{ x: number; y: number; pos: number[] } | null>(null);
  // The picture as big as its space allows, in the comp's shape.
  const viewBox = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = viewBox.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setSpace({ w: e.contentRect.width - 16, h: e.contentRect.height - 16 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [nested]);
  const viewW = Math.max(120, Math.round(zoom * Math.min(space.w, (space.h * comp.w) / comp.h)));
  const viewH = Math.round((viewW * comp.h) / comp.w);
  const k = viewW / comp.w;

  const editMask = layer?.masks?.[maskIndex];
  const pathName = editMask ? 'masks.' + maskIndex + '.path' : 'shapes.0.path';
  const rawPath = editMask?.path ?? (layer?.shapes?.[0]?.ty === 'path' ? layer.shapes[0].path : null);
  // On its way from one shape to another it has points of neither: those are pulled at its keyframes.
  const changing = isKeyed(rawPath ?? undefined) && (rawPath as { k: Key<unknown>[] }).k.some((q) => q.turn !== undefined) && !(rawPath as { k: Key<unknown>[] }).k.some((q) => Math.abs(q.t - lt(layer)) < 0.5 / comp.fps);
  const editablePath = rawPath && !changing && !isExpr(rawPath) && !layer?.threeD ? propAt(rawPath, { v: [], i: [], o: [], c: false }, { t: lt(layer) }) : null;
  useEffect(() => setMaskIndex(-1), [sel]);
  const precompose = () => {
    if (!layer) return;
    if (
      layer.parent ||
      layer.matte ||
      layer.threeD ||
      layer.type === 'adjustment' ||
      layer.type === 'camera' ||
      comp.layers.some((x) => x.parent === layer.id || x.matte?.layer === layer.id)
    ) {
      setNote('Choose an independent 2D layer to precompose.');
      return;
    }
    const id = 'nested' + Date.now();
    const { blend, hidden, solo, ...inside } = layer;
    const nested = { ...comp, bg: undefined, assets: undefined, layers: [inside] };
    remember();
    onChange({
      ...comp,
      assets: { ...comp.assets, [id]: nested },
      layers: comp.layers.map((x) =>
        x !== layer
          ? x
          : {
              type: 'precomp',
              id: layer.id,
              name: layer.name,
              blend,
              hidden,
              solo,
              precomp: { comp: id },
            },
      ),
    });
  };

  // Timeline.
  const animatedPaths = keyedIn;
  const layerTracks = useMemo(() => (layer ? keyedIn(layer).filter((p) => p.keys.length > 0) : []), [layer]);

  const labelWidth = HEADS;
  /** What is said and played under this title, in its own seconds. */
  const hears = useMemo((): MotionHears | null => {
    if (!heardHere) return null;
    const end = clipStart + comp.duration;
    const [music, voice] = (['music', 'voice'] as const).map((k) => measure(heardHere, k, clipStart, end));
    const words = heardHere.words.filter((w) => w.end > clipStart && w.start < end).map((w) => ({ ...w, start: w.start - clipStart, end: w.end - clipStart }));
    return music || voice || words.length ? { words, music: music?.levels ?? null, voice: voice?.levels ?? null, beats: music?.beats ?? [] } : null;
  }, [heardHere, clipStart, comp.duration]);
  const [lanes, setLanes] = useState(() => {
    try {
      return localStorage.getItem('dhvani.motion.soundLanes') !== '0';
    } catch {
      return true;
    }
  });
  const flipLanes = () => {
    setLanes(!lanes);
    try {
      localStorage.setItem('dhvani.motion.soundLanes', lanes ? '0' : '1');
    } catch {
      // Kept for this window only.
    }
  };
  const [room, setRoom] = useState(900);
  const bottomBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = bottomBox.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setRoom(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [nested, rightView]);
  const tlW = Math.max(180, (room - labelWidth - 14) * timelineZoom);
  /** Seconds as pixels across the lanes, which leave a keyframe at either end room to be seen whole. */
  const spanW = tlW - 2 * LANE_PAD;
  const timeX = (s: number) => LANE_PAD + (s / comp.duration) * spanW;
  const keyDrag = useRef<{ layer: string; path: string; from: number; x0: number } | null>(null);

  const selectedKeys: Key<unknown>[] = useMemo(() => {
    if (!selProp || !layer) return [];
    const raw = getAt(layer, selProp.path) as Prop<unknown>;
    return isKeyed(raw) ? sortKeys(raw.k) : isExpr(raw) && (raw as { k?: Key<unknown>[] }).k ? sortKeys((raw as { k: Key<unknown>[] }).k) : [];
  }, [selProp, layer]);
  const graphKey =
    selectedKeys.find((kk) => Math.abs(kk.t - (selProp?.t ?? -1)) < 1e-6) ??
    selectedKeys.find((kk, i) => i < selectedKeys.length - 1 && kk.t <= lt(layer) && selectedKeys[i + 1].t > lt(layer)) ??
    selectedKeys[0];
  const setEase = (ease: Ease) => {
    if (!layer || !selProp || !graphKey) return;
    commit([{ op: 'key', layer: layer.id, path: selProp.path, t: graphKey.t, e: ease }]);
  };

  const exportLottie = () => {
    const blob = new Blob([JSON.stringify(compToLottie(comp))], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(title ?? comp.name ?? 'comp').replace(/[^\w\- ]+/g, '').trim() || 'comp'}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const importLottie = async (file: File) => {
    try {
      const data = JSON.parse(await file.text());
      const c = data.dhvaniMotion === 1 ? normalizeComp(data.comp) : lottieToComp(data);
      if (!c) return setNote(`${file.name} is not a Lottie animation.`);
      remember();
      onChange(c);
      setSel(c.layers[0]?.id ?? null);
      setT(0);
      setSelProp(null);
    } catch {
      setNote(`${file.name} could not be read.`);
    }
  };
  const mine = useMotions();
  useEffect(() => void loadMotions().catch(() => undefined), []);
  const savePreset = (given: string) => {
    const name = given.trim();
    if (!name) return;
    setNaming(null);
    if (renaming) {
      setRenaming(null);
      void keepMotion({ ...renaming, name }).then(() => setNote(`It is “${name}” now.`), (e) => setNote(e instanceof Error ? e.message : String(e)));
      return;
    }
    // Kept with what Video edit can change of it; the same here, so both are alike.
    const whole = toKeep({ ...comp, name });
    if (!comp.controls?.length && whole.controls?.length) commit([{ op: 'settings', list: 'auto' }]);
    const said = (whole.controls ?? []).map((c) => c.label).filter((x, n, all) => all.indexOf(x) === n);
    void keepMotion({ id: findMotion(mine, name)?.id, about: findMotion(mine, name)?.about, name, comp: whole }).then(
      () => setNote(`“${name}” is in Titles › Mine. ${said.length ? `Changed in Video edit: ${said.slice(0, 6).join(', ')}${said.length > 6 ? ` and ${said.length - 6} more` : ''}.` : ''}`),
      (e) => setNote(e instanceof Error ? e.message : String(e))
    );
  };
  /** A setting of Video edit's, seen where it is made: its layer picked, its row lit. */
  const showSetting = (t: ControlTarget) => {
    if (t.asset) {
      const holder = comp.layers.find((x) => x.precomp?.comp === t.asset);
      if (holder) selectLayer(holder.id);
      setNote('It is inside a nested one: open that to see it.');
      return;
    }
    selectLayer(t.layer);
    setSelProp({ base: '', path: t.path });
    setTab(t.path.startsWith('text.') ? 'Text' : t.path.startsWith('shapes.') || t.path.startsWith('solid.') ? 'Shape' : t.path.startsWith('effects.') ? 'Effects' : 'Layer');
  };
  const lottieInput = useRef<HTMLInputElement>(null);
  const [selection, setSelection] = useState<string[]>([]);

  const [library, setLibrary] = useState<Kinds>(fresh ? 'Titles' : '3D');
  const [search, setSearch] = useState('');
  const selected = comp.layers.filter((l) => l.id === sel || selection.includes(l.id));
  /** Effects made by AI apps and kept in Dhvani. */
  const made = useEffects();
  useEffect(() => void loadEffects().catch(() => undefined), []);
  const [mineMenu, setMineMenu] = useState<{ of: KeptMotion; x: number; y: number } | null>(null);
  /** The kept one being given another name, in the same strip as a new one. */
  const [renaming, setRenaming] = useState<KeptMotion | null>(null);
  const [madeMenu, setMadeMenu] = useState<{ made: MadeEffect; x: number; y: number } | null>(null);
  /** An effect as it is put on: one of the engine's by its kind, or a made one ("made:" and its id), whole. */
  const effectOf = (code: string): Effect | null => {
    const own = code.startsWith('made:') ? made.find((m) => m.id === code.slice(5)) : undefined;
    if (own) return { type: 'custom', name: own.name, made: own, p: {} };
    const type = EFFECT_TYPES.find((t) => t === code);
    return type ? { type, p: {} } : null;
  };
  const addEffect = (code: string, targets = selected) => {
    const effect = effectOf(code);
    if (!effect) return;
    if (!targets.length) return setNote('Select a layer to apply an effect');
    commit(targets.map((l) => ({ op: 'set', layer: l.id, path: 'effects', value: [...(l.effects ?? []), effect] })));
  };
  /** The effects of an "+ Effect" menu, the made ones first. */
  const effectChoices = (
    <>
      {made.length > 0 && (
        <optgroup label="Made with AI">
          {made.map((m) => (
            <option key={m.id} value={`made:${m.id}`}>
              {m.name}
            </option>
          ))}
        </optgroup>
      )}
      <optgroup label="Dhvani's own">
        {EFFECT_TYPES.map((f) => (
          <option key={f} value={f}>
            {nice(f)}
          </option>
        ))}
      </optgroup>
    </>
  );
  /** The Library's cards as one-line rows. */
  const [list, setList] = useState(false);
  /** A ready title clicked: beside what is here, or in its place. */
  const [replacing, setReplacing] = useState(fresh);

  const split = () => {
    if (!layer) return;
    const ops = splitOps(comp, layer, t);
    if (ops.length) commit(ops);
    else setNote('Place the playhead inside an unlocked clip');
  };
  const marker = () =>
    mark((ms) => (ms.some((x) => Math.abs(x - t) < 0.5 / comp.fps) ? ms.filter((x) => Math.abs(x - t) >= 0.5 / comp.fps) : [...ms, t]));
  const keyAt = () => {
    if (!layer) return;
    const path = selProp?.path || 'transform.opacity',
      at = lt(layer),
      raw = getAt(layer, path) as Prop<unknown>;
    const value = propAt(raw, transformDefs(layer, comp).find((def) => def.path === path)?.def ?? TEXT_DEFS.find((def) => def.path === path)?.def, {
      t: at,
    });
    if (value === undefined) return setNote('Choose a property in the Inspector first');
    const hit = isKeyed(raw) && raw.k.find((k) => Math.abs(k.t - at) < 0.5 / comp.fps);
    commit([hit ? { op: 'unkey', layer: layer.id, path, t: hit.t } : { op: 'key', layer: layer.id, path, t: at, v: value }]);
    setSelProp({ base: '', path, t: at });
  };
  const slide = (e: React.PointerEvent, l: Layer, edge = '') => {
    selectLayer(l.id);
    if (l.locked) {
      e.stopPropagation();
      return;
    }
    const a = l.in ?? 0,
      b = l.out ?? comp.duration,
      min = 1 / comp.fps;
    let moved = false;
    drag(e, (dx) => {
      if (!moved && Math.abs(dx) < 2) return;
      if (!moved) {
        remember();
        setPlaying(false);
        moved = true;
      }
      const d = (dx / spanW) * comp.duration;
      const base = edge === 'end' ? b : a;
      const points = [t, ...markers, ...comp.layers.filter((x) => x !== l).flatMap((x) => [x.in ?? 0, x.out ?? comp.duration])];
      const target = snap ? points.find((x) => Math.abs(((x - base - d) / comp.duration) * spanW) < 7) : undefined;
      const n = target ?? Math.round((base + d) * comp.fps) / comp.fps;
      const start = clamp(n, 0, comp.duration - b + a);
      const update =
        edge === 'start'
          ? { in: clamp(n, 0, b - min) }
          : edge === 'end'
            ? { out: clamp(n, a + min, comp.duration) }
            : { in: start, out: b + start - a, start: (l.start ?? 0) + start - a, ...(l.cue ? { cue: { ...l.cue, lead: Math.round(((l.cue.lead ?? 0) + a - start) * 1000) / 1000 } } : {}) };
      onChange({ ...comp, layers: comp.layers.map((x) => (x === l ? { ...x, ...update } : x)) });
    });
  };
  /** Opens a panel under the picture, or puts it away; one of the two sides always stays. */
  const flipPane = (v: LeftView | RightView) => {
    if (v === 'Nodes' || v === 'Color') {
      const next = leftView === v ? null : v;
      setLeftView(next);
      if (!next && !rightView) setRightView('Keyframes');
      return;
    }
    const next = rightView === v ? null : v;
    setRightView(next);
    if (!next && !leftView) setLeftView('Nodes');
    if (next === 'Spline' && layer && !selProp) {
      const first = animatedPaths(layer).find((p) => p.keys.length > 1);
      if (first) setSelProp({ base: '', path: first.path });
    }
  };
  const openDemo = async () => {
    try {
      const c = await (await import('../services/comp/horizon.ts')).horizon();
      if (latest.current !== comp) return setNote('Composition changed while loading. Open Horizon again.');
      remember();
      restore(c);
      selectLayer(c.layers[0].id);
      setT(3.4);
      setMonitor(true);
      handle(false);
      setRightView('Keyframes');
      setNote('');
    } catch (error) {
      setNote(String(error));
    }
  };
  const finish = (f: Finish) => {
    const { name, fill } = f;
    const patch = finishPatch(f, comp.w, layer?.surroundings);
    if (layer?.text) {
      commit(Object.entries({ ...patch, 'text.fill': fill }).map(([path, value]) => ({ op: 'set', layer: layer.id, path, value })));
    } else {
      const id = 'metal' + Date.now();
      commit([
        {
          op: 'addLayer',
          index: 0,
          layer: {
            ...LAYER_TEMPLATES.Text(comp),
            ...patch,
            id,
            name,
            text: { ...LAYER_TEMPLATES.Text(comp).text!, text: words || 'TITLE', fill, size: comp.w * 0.085 },
          },
        },
      ]);
      selectLayer(id);
    }
  };
  if (nested && comp.assets?.[nested])
    return (
      <CompEditor
        comp={{ ...comp.assets[nested], assets: comp.assets }}
        onChange={(updated) => {
          const { assets, ...sub } = updated;
          remember('Changed inside a nested one');
          // What Video edit shows of it stays on the same parts.
          const controls = sub.layers.reduce((list, l) => {
            const was = comp.assets?.[nested]?.layers.find((x) => x.id === l.id);
            return was && list ? controlsAfter(list, was, l, nested) : list;
          }, comp.controls);
          onChange({ ...comp, ...(controls ? { controls } : {}), assets: { ...comp.assets, ...assets, [nested]: sub } });
        }}
        onClose={() => setNested(null)}
        title={'Nested · ' + (layer?.name ?? nested)}
        words={words}
        back={title || comp.name || 'Back'}
        inside
      />
    );

  // ---- What the menus do ----
  /** A ready title or one of your own, made with these words: in the place of what is here, or as one more layer. */
  const placeTitle = (name: string, make: (text: string) => Comp | null) => {
    if (replacing) {
      const whole = make(words?.trim() || 'TEXT');
      if (!whole) return;
      remember();
      onChange(whole);
      selectLayer(whole.layers[0]?.id ?? null);
      return;
    }
    const made = make(words || 'TITLE');
    if (!made) return;
    const id = 'title' + Date.now();
    commit([
      { op: 'asset', id, comp: made },
      { op: 'addLayer', layer: { type: 'precomp', id, name, precomp: { comp: id } } },
    ]);
    selectLayer(id);
  };
  const pickPreset = (p: (typeof COMP_PRESETS)[number]) => {
    // In this picture's own shape, 9:16 too, and as big as a new title comes.
    const size = Math.round(Math.min(comp.w * (p.group === '3D' ? 0.13 : 0.08), comp.h * 0.2));
    placeTitle(p.name, (text) => buildPreset(p.id, { text, duration: comp.duration, w: comp.w, h: comp.h, size }) ?? null);
  };
  const lightWith = (light: string) => {
    if (!layer) return;
    commit(Object.entries({ threeD: true, lighting: 100, lightType: light }).map(([path, value]) => ({ op: 'set', layer: layer.id, path, value })));
    setTab('3D');
  };
  const addEmitter = (kind: string) => {
    const id = 'emitter' + Date.now();
    commit([{ op: 'addLayer', layer: { id, type: 'shape', name: nice(kind), particles: emitterPreset(kind as Parameters<typeof emitterPreset>[0]) } }]);
    selectLayer(id);
  };
  const addLayer = (make: (c: Comp) => Partial<Layer> & { type: LayerType }) => {
    const l = make(comp);
    const id = `${l.type}${Date.now().toString(36)}`;
    commit([{ op: 'addLayer', layer: { ...l, id }, index: 0 }]);
    selectLayer(id);
  };
  const hasFootage = (x: Layer) => Boolean(x.image?.clip || x.image?.frames?.length);
  const canTrack = Boolean(layer && !layer.parent && (!layer.threeD || layer.type === 'camera') && comp.layers.some((x) => hasFootage(x) && x !== layer));
  const track = async () => {
    if (!layer) return;
    try {
      const source = comp.layers.find((x) => hasFootage(x) && x !== layer)!;
      const { trackFootage } = await import('../services/comp/track.ts');
      const keys = await trackFootage(comp, source, layer, setNote);
      if (latest.current !== comp) throw new Error('Comp changed. Track again.');
      commit(keys);
    } catch (error) {
      setNote(String(error));
    }
  };
  const nestedComp = layer?.precomp ? comp.assets?.[layer.precomp.comp] : undefined;
  /** The one layer inside a nested one back in its place, dropping the wrapper's transform. */
  const unpack = () => {
    if (!layer || !nestedComp) return;
    remember();
    onChange({
      ...comp,
      layers: comp.layers.map((x) => (x !== layer ? x : { ...nestedComp.layers[0], id: layer.id, blend: layer.blend, hidden: layer.hidden, solo: layer.solo })),
    });
  };
  const penMask = () => {
    if (!pen || !layer || !handles) return;
    const [a, b, c, d, e, f] = invertAffine(affine(handles.matrix));
    const vertices = pen.map(([x, y]) => [a * x + c * y + e, b * x + d * y + f]);
    const zero = pen.map(() => [0, 0]);
    const index = layer.masks?.length ?? 0;
    commit([{ op: 'set', layer: layer.id, path: 'masks.' + index, value: { mode: 'add', path: { v: vertices, i: zero, o: zero, c: true } } }]);
    setMaskIndex(index);
    setPen(null);
  };
  const penPath = () => {
    if (!pen) return;
    const id = 'path' + Date.now();
    const zero = pen.map((): [number, number] => [0, 0]);
    commit([
      {
        op: 'addLayer',
        layer: {
          id,
          type: 'shape',
          name: 'Pen path',
          transform: { position: [comp.w / 2, comp.h / 2], anchor: [comp.w / 2, comp.h / 2] },
          shapes: [
            { ty: 'path', path: { v: pen, i: zero, o: zero, c: false } },
            { ty: 'stroke', width: 6, color: '#ffffff' },
          ],
        },
      },
    ]);
    setSel(id);
    setPen(null);
  };
  const setComp = (set: Partial<Comp>) => commit([{ op: 'comp', set }]);
  /** A fill, a trim or another part, into the layer's first group, where its outlines are. */
  const addPart = (l: Layer, name: string) => {
    const list: ShapeItem[] = structuredClone(l.shapes ?? []);
    const group = list.find((g) => g.ty === 'group');
    const into = group?.ty === 'group' ? group.items : list;
    const item = structuredClone(PART_ADDS[name]) as ShapeItem;
    // Colours paint what stands over them, the first on top; what bends an outline goes before the colours.
    const paint = into.findIndex((x) => /fill|stroke/.test(x.ty));
    if (paint >= 0) into.splice(paint, 0, item);
    else into.push(item);
    commit([{ op: 'set', layer: l.id, path: 'shapes', value: list }]);
  };
  const openMenu = (kind: 'tools' | 'save' | 'layer', e: React.MouseEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setMenu({ kind, x: kind === 'layer' ? box.left : box.right - 236, y: box.bottom + 4 });
  };
  const menus: Record<'tools' | 'save' | 'layer', { title: string; headings?: string[]; groups: MenuItem[][] }> = {
    tools: {
      title: 'Motion tools',
      headings: ['Footage', 'Picked layer', 'Preview', 'More'],
      groups: [
        [
          { label: 'Add videos, pictures or 3D models (.glb)', icon: ImageIcon, on: () => footage.current?.click() },
          { label: 'Link a long video', icon: Link2, on: () => linkedInput.current?.click() },
          { label: "Copy a title's motion from a video", icon: Film, on: () => referenceInput.current?.click() },
        ],
        [
          { label: layer?.type === 'camera' ? 'Track the camera (flat scene)' : layer?.pin ? 'Track its corners on the video' : 'Track it on the video', icon: Crosshair, on: () => void track(), disabled: !canTrack },
          { label: layer?.pin ? 'Remove the corner pin' : 'Corner pin', icon: ScanLine, on: () => layer && commit([{ op: 'set', layer: layer.id, path: 'pin', value: layer.pin ? null : {} }]), disabled: !layer },
          { label: 'Draw a path or a mask', icon: PenTool, on: () => setPen([]) },
          { label: 'Keys from a sound', icon: Music2, on: () => sound.current?.click(), disabled: !layer },
          ...(layer?.precomp
            ? [
                { label: 'Open nested', icon: GroupIcon, on: () => { setPlaying(false); setNested(layer.precomp!.comp); }, disabled: !nestedComp },
                { label: 'Unpack', icon: Ungroup, on: unpack, disabled: nestedComp?.layers.length !== 1 },
              ]
            : [{ label: 'Nest it (Precompose)', icon: GroupIcon, on: precompose, disabled: !layer }]),
        ],
        [
          { label: 'Sound', on: () => setMonitor(!monitor), checked: monitor },
          ...(hears ? [{ label: 'Music and words over the layers', on: flipLanes, checked: lanes }] : []),
          { label: 'Onion skin', on: () => setOnion(!onion), checked: onion },
          { label: 'Snap', on: () => setSnap(!snap), checked: snap },
          { label: 'Loop', on: () => setComp({ loop: !comp.loop }), checked: Boolean(comp.loop) },
          { label: 'GPU mix', on: () => setComp({ gpuComposite: !comp.gpuComposite }), checked: Boolean(comp.gpuComposite) },
        ],
        [
          { label: 'Length and frame rate', icon: Settings2, on: () => { showRight(true); showHist(false); setTab('Motion'); } },
          { label: 'Open the Horizon sample', icon: Film, on: () => void openDemo() },
          { label: 'Keyboard shortcuts', icon: Keyboard, on: () => help(true) },
        ],
      ],
    },
    save: {
      title: 'Save or export',
      headings: ['Keep', 'Export', 'Open'],
      groups: [
        [
          { label: 'Keep in My animations', icon: Bookmark, on: () => setNaming(title ?? comp.name ?? 'My animation') },
          { label: 'Dhvani template (.json)', icon: Save, shortcut: 'Ctrl S', on: () => void startExport('template') },
        ],
        [
          { label: 'Lottie (.json)', icon: Download, on: exportLottie },
          { label: 'PNG of this frame', icon: ImageIcon, on: () => void startExport('frame') },
          { label: 'PNG sequence (.zip)', icon: Layers, on: () => void startExport('png') },
          { label: 'ProRes 4444, see-through', icon: Film, on: () => void startExport('mov') },
          { label: 'WebM, see-through', icon: Film, on: () => void startExport('webm') },
        ],
        [{ label: 'Lottie or template (.json)', icon: FolderOpen, on: () => lottieInput.current?.click() }],
      ],
    },
    layer: {
      title: 'Add a layer',
      groups: [
        Object.entries(LAYER_TEMPLATES).map(([name, make]) => ({ label: ADD_NAMES[name] ?? name, icon: ADD_ICONS[name] ?? Shapes, on: () => addLayer(make) })),
      ],
    },
  };
  // ---- The Library's cards ----
  const found = (name: string) => name.toLowerCase().includes(search.trim().toLowerCase());
  const presetCards = (threeD: boolean) =>
    COMP_PRESETS.filter((p) => (p.group === '3D') === threeD && (found(p.name) || (threeD && found('3D')))).map((p) => (
      <LiveCard
        key={p.id}
        label={p.name}
        title={`${p.name}: ${p.description}`}
        still={1.5}
        make={() => buildPreset(p.id, { text: 'TYPE', w: 640, h: 360, size: threeD ? 125 : 105 })}
        onPick={() => pickPreset(p)}
      />
    ));
  const mineCards = () =>
    mine
      .filter((p) => found(p.name))
      .map((p) => (
        <LiveCard
          key={p.id}
          label={p.name}
          of={String(p.at)}
          title={`${p.name}${p.about ? `: ${p.about}` : ''}. Kept in My animations; right-click to rename or delete it`}
          still={1.5}
          make={() => p.comp}
          onPick={() => placeTitle(p.name, () => JSON.parse(JSON.stringify(!fresh && words?.trim() ? withWords(p.comp, [words]) : p.comp)))}
          onMenu={(x, y) => setMineMenu({ of: p, x, y })}
        />
      ));
  const madeCards = () =>
    made
      .filter((m) => found(m.name))
      .map((m) => (
        <LiveCard
          key={m.id}
          label={m.name}
          of={JSON.stringify([m.code, m.settings])}
          effect={`made:${m.id}`}
          title={`${m.name}${m.about ? `: ${m.about}` : ''}. Click for the picked layer, or drag it onto a layer; right-click to delete it`}
          make={() => madeSample(m)}
          onPick={() => addEffect(`made:${m.id}`)}
          onMenu={(x, y) => setMadeMenu({ made: m, x, y })}
        />
      ));
  const engineCards = () =>
    EFFECT_TYPES.filter((f) => found(nice(f))).map((f) => (
      <LiveCard key={f} label={nice(f)} effect={f} title={`${nice(f)}: click for the picked layer, or drag it onto a layer`} make={() => effectSample(f)} onPick={() => addEffect(f)} />
    ));
  const cardsOf = (kind: Kinds): React.ReactNode[] =>
    kind === '3D'
      ? [
          ...FINISHES.filter((f) => found(f.name)).map((f) => (
            <LiveCard key={f.name} label={f.name} title={layer?.text ? `${f.name}: the picked text in it` : `${f.name}: a new 3D text`} make={() => finishSample(f)} onPick={() => finish(f)} />
          )),
        ]
      : kind === 'Titles'
        ? [...presetCards(true), ...presetCards(false)]
        : kind === 'Mine'
          ? mineCards()
          : kind === 'Particles'
          ? ['confetti', 'circle', 'fire', 'smoke', 'sparks', 'water'].filter((k) => found(nice(k))).map((k) => <LiveCard key={k} label={nice(k)} still={1.6} make={() => particleSample(k)} onPick={() => addEmitter(k)} />)
          : kind === 'Lighting'
            ? (['directional', 'point', 'spot'] as const).filter((k) => found(nice(k))).map((k) => (
                <LiveCard key={k} label={nice(k)} title={layer ? `${nice(k)} light on the picked layer` : 'Pick a layer first'} disabled={!layer} make={() => lightSample(k)} onPick={() => lightWith(k)} />
              ))
            : kind === 'Effects'
              ? [...madeCards(), ...engineCards()]
              : kind === 'Audio'
                ? ['Atmosphere', 'Low Pulse', 'Deep Space', 'Shimmer'].filter(found).map((x) => (
                    <button key={x} type="button" className="ms-row" title={`${x}: made here as the soundtrack`} onClick={() => void addMusic('tone:' + x)}>
                      <Music2 />
                      {x}
                    </button>
                  ))
                : comp.layers.filter((x) => found(x.name || x.id)).map((x) => {
                    const Icon = LAYER_ICONS[x.type] ?? Layers;
                    return (
                      <button key={x.id} type="button" className="ms-row" aria-pressed={x.id === sel} onClick={() => selectLayer(x.id)}>
                        <Icon />
                        {x.name || x.id}
                      </button>
                    );
                  });
  const searching = search.trim() !== '';
  const hits = searching ? KINDS.map((k) => ({ ...k, cards: cardsOf(k.id) })).filter((k) => k.cards.length > 0) : [];
  const listed = (kind: Kinds) => kind === 'Audio' || kind === 'Media';

  // ---- The Inspector's tabs: only what the picked layer has ----
  const tabs: { id: Tab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: string }[] = [
    ...(layer?.text ? [{ id: 'Text' as const, label: 'Text', icon: Type }] : []),
    ...(layer?.shapes ? [{ id: 'Shape' as const, label: 'Shape', icon: Shapes }] : []),
    ...(layer?.model ? [{ id: 'Shape' as const, label: 'Model', icon: Box }] : []),
    ...(layer ? [{ id: 'Layer' as const, label: 'Layer', icon: Move }] : []),
    ...(layer && layer.type !== 'camera' && layer.type !== 'null' ? [{ id: '3D' as const, label: '3D', icon: Box }, { id: 'Effects' as const, label: 'Effects', icon: EffectsIcon, badge: layer.effects?.length ? String(layer.effects.length) : undefined }] : []),
    { id: 'Motion' as const, label: 'Motion', icon: Film },
  ];
  // A shape's own tab stands where a text's does.
  const tab: Tab = tabs.some((x) => x.id === tabPicked) ? tabPicked : tabs[0].id;
  const many = selected.length > 1 && tab !== 'Motion';
  const depthRows = /^(surface|surfaceScale|bevelStyle|extrusion|bevel|sideColor|metallic|roughness|reflection|gloss)$/;
  const lightRows = /^(surroundings|light|spot|castShadow)/;
  const LayerIcon = layer ? (LAYER_ICONS[layer.type] ?? Layers) : Film;
  const chip = 'h-6 rounded-md flex items-center justify-center text-slate-200 hover:bg-white/10 disabled:opacity-40 cursor-default';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Motion"
      data-own-undo=""
      // Under the app's bar, as Video edit, whose frame this is (2026-12-22).
      className={`ve-pro ms-root fixed inset-x-0 bottom-0 z-[45] flex flex-col bg-[#0b0c0d] text-slate-100 ${cinema ? 'ms-full' : ''}`}
      style={{ top: barHeight }}
    >
      <div hidden>
        <input
          ref={lottieInput}
          type="file"
          accept=".json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void importLottie(f);
          }}
        />
        <input
          ref={footage}
          type="file"
          multiple
          accept="video/*,image/*,.glb,.gltf"
          onChange={(ev) => {
            void importMedia(Array.from(ev.target.files ?? []), false);
            ev.target.value = '';
          }}
        />
        <input
          ref={sound}
          type="file"
          accept="audio/*"
          onChange={(ev) => {
            void importMedia(Array.from(ev.target.files ?? []), true);
            ev.target.value = '';
          }}
        />
        <input
          type="file"
          ref={referenceInput}
          accept="video/*"
          onChange={async (ev) => {
            const file = ev.target.files?.[0];
            ev.target.value = '';
            if (!file) return;
            setPlaying(false);
            try {
              const { analyzeReference } = await import('../services/comp/reference.ts');
              const result = await analyzeReference(
                file,
                comp,
                typeof layer?.text?.text === 'string' ? layer.text.text : words || 'TITLE',
                setNote,
              );
              if (latest.current !== comp) throw new Error('Comp changed. Analyze again.');
              commit([{ op: 'addLayer', layer: result.layer }]);
              setSel(result.layer.id);
              setSelection([]);
              setT(0);
              setNote(result.message);
            } catch (error) {
              setNote(String(error));
            }
          }}
        />
        <input
          type="file"
          ref={linkedInput}
          accept="video/*"
          onChange={async (ev) => {
            const f = ev.target.files?.[0];
            ev.target.value = '';
            if (!f) return;
            try {
              const video = await linkVideo(f, comp);
              if (latest.current !== comp) return;
              commit([
                { op: 'addLayer', layer: video, index: comp.layers.length },
                { op: 'comp', set: { duration: Math.max(comp.duration, video.out ?? 0) } },
              ]);
              setSel(video.id);
              setNote('Video saved in this local profile. Templates reference this copy.');
            } catch (e) {
              setNote(String(e));
            }
          }}
        />
      </div>
      <div className="ms-bar">
        <button type="button" onClick={onClose} title={`Back to ${back} (Esc). Every change is kept.`}>
          <ArrowLeft />
          {back}
        </button>
        <i aria-hidden="true" />
        <b>Motion</b>
        <input
          aria-label="Name of this motion"
          title="Its name: type to rename"
          value={comp.name ?? title ?? 'Motion'}
          onChange={(e) => setComp({ name: e.target.value })}
        />
        {/* What it has to say stands in the bar's free middle: a row of its own pushed the whole workspace down */}
        <span role="status" className="flex-1 min-w-0 flex items-center justify-center gap-1 px-2 text-[11px] text-slate-200">
          {note && (
            <>
              <span className="min-w-0 truncate" title={note}>{note}</span>
              <button type="button" title="Close" aria-label="Close" onClick={() => setNote('')} className="shrink-0 w-6 h-6 rounded-[3px] grid place-items-center hover:bg-white/10">
                <X />
              </button>
            </>
          )}
        </span>
        <button type="button" title="Undo (Ctrl + Z)" aria-label="Undo" disabled={!history.length} onClick={undo}>
          <Undo2 />
        </button>
        <button type="button" title="Redo (Ctrl + Y)" aria-label="Redo" disabled={!future.length} onClick={redo}>
          <Redo2 />
        </button>
        <button type="button" aria-haspopup="menu" aria-expanded={menu?.kind === 'tools'} onClick={(e) => openMenu('tools', e)}>
          Motion tools
          <ChevronDown />
        </button>
        {exporting ? (
          <button type="button" onClick={() => exporting.abort()}>
            <X />
            Cancel export
          </button>
        ) : (
          <button type="button" aria-haspopup="menu" aria-expanded={menu?.kind === 'save'} onClick={(e) => openMenu('save', e)}>
            Save or export
            <ChevronDown />
          </button>
        )}
        <button type="button" className="ms-done" onClick={onClose} title={`Done: back to ${back}. Every change is kept.`}>
          Done
        </button>
      </div>
      {menu && (
        <PopupMenu x={menu.x} y={menu.y} title={menus[menu.kind].title} label={menus[menu.kind].title} headings={menus[menu.kind].headings} groups={menus[menu.kind].groups} onClose={() => setMenu(null)} />
      )}
      {mineMenu && (
        <PopupMenu
          x={mineMenu.x}
          y={mineMenu.y}
          title={mineMenu.of.name}
          label={mineMenu.of.name}
          headings={[undefined, 'Titles made from it stay']}
          groups={[
            [{ label: 'Rename', icon: Type, on: () => { setRenaming(mineMenu.of); setNaming(mineMenu.of.name); } }],
            [{ label: 'Delete it for good', icon: Trash2, danger: true, on: () => void deleteMotion(mineMenu.of.id).then(() => setNote(`“${mineMenu.of.name}” is deleted`), () => setNote('It could not be deleted. Try again.')) }],
          ]}
          onClose={() => setMineMenu(null)}
        />
      )}
      {madeMenu && (
        <PopupMenu
          x={madeMenu.x}
          y={madeMenu.y}
          title={madeMenu.made.name}
          label={madeMenu.made.name}
          headings={[undefined, 'Titles that have it keep it']}
          groups={[
            [{ label: 'Put on the picked layer', icon: Plus, disabled: !selected.length, on: () => addEffect(`made:${madeMenu.made.id}`) }],
            [{ label: 'Delete it for good', icon: Trash2, danger: true, on: () => void deleteEffect(madeMenu.made.id).then(() => setNote(`“${madeMenu.made.name}” is deleted`), () => setNote('It could not be deleted. Try again.')) }],
          ]}
          onClose={() => setMadeMenu(null)}
        />
      )}
      {naming !== null && (
        <form
          className="ms-strip"
          onSubmit={(e) => {
            e.preventDefault();
            savePreset(naming);
          }}
        >
          <label htmlFor="motion-preset-name">{renaming ? `Rename “${renaming.name}” to` : 'Keep in My animations as'}</label>
          <input id="motion-preset-name" autoFocus value={naming} maxLength={60} onChange={(e) => setNaming(e.target.value)} onFocus={(e) => e.target.select()} onKeyDown={(e) => e.key === 'Escape' && (setNaming(null), setRenaming(null))} />
          <button type="submit" className="ms-done" disabled={!naming.trim() || Boolean(renaming && findMotion(mine, naming) && findMotion(mine, naming)?.id !== renaming.id)} title={renaming && findMotion(mine, naming) && findMotion(mine, naming)?.id !== renaming.id ? 'There is one by that name already' : undefined}>
            {!renaming && findMotion(mine, naming) ? 'Replace' : 'Save'}
          </button>
          <button type="button" onClick={() => (setNaming(null), setRenaming(null))}>
            Cancel
          </button>
        </form>
      )}
      <div
        className="ms-grid"
        style={{
          gridTemplateColumns: (cinema ? 0 : libWidth) + 'px minmax(0,1fr) ' + (right && !cinema ? rightW + 'px' : '0px'),
          gridTemplateRows: 'minmax(0,1fr) ' + (cinema ? 0 : height) + 'px',
        }}
      >
        <aside aria-label="Library" className="ms-lib" hidden={cinema}>
          {left && <div className="ms-size" title="Drag to make the Library wider or narrower" onPointerDown={(e) => drag(e, (x) => LW(clamp(libWidth + x, 250, innerWidth * 0.35)))} />}
          <nav aria-label="Panels" style={{ width: RAIL }} className="shrink-0 flex flex-col gap-px px-1 py-1 overflow-y-auto overflow-x-hidden [scrollbar-width:none] border-r border-black">
            {KINDS.map(({ id, label, icon: Icon, hint }) => {
              const on = left && !searching && library === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={on}
                  title={on ? `${label}: click again to put the panel away` : `${label}: ${hint}`}
                  onClick={() => {
                    showLeft(!on);
                    setLibrary(id);
                    setSearch('');
                  }}
                  className={`relative flex-[0_1_48px] min-h-[32px] rounded-md flex flex-col items-center justify-center gap-0.5 cursor-default outline-none focus-visible:ring-1 focus-visible:ring-slate-400 ${on ? 'bg-white/[0.1] text-white' : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.05]'}`}
                >
                  <Icon className="w-[20px] h-[20px]" />
                  <span className="max-w-full px-0.5 truncate text-[10px] leading-[13px]">{label}</span>
                </button>
              );
            })}
          </nav>
          {left && (
            <div className="flex-1 min-w-0 min-h-0 flex flex-col">
              <div className="vphead ms-head-bar">
                <b>{searching ? 'Search' : KINDS.find((k) => k.id === library)!.label}</b>
                <span className="flex-1" />
                {(searching || !listed(library)) && (
                  <button type="button" aria-pressed={list} aria-label="Show as a list" title={list ? 'Show as cards' : 'Show as a list'} onClick={() => setList(!list)} className={`${chip} w-6`}>
                    <List className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <div className="shrink-0 flex flex-col gap-1.5 p-2 border-b border-edge">
                <label className="ms-search">
                  <Search aria-hidden="true" />
                  <input
                    value={search}
                    aria-label="Search the Library"
                    placeholder="Search titles, effects, particles"
                    onChange={(ev) => setSearch(ev.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && search) {
                        e.stopPropagation();
                        setSearch('');
                      }
                    }}
                  />
                  {searching && (
                    <button type="button" title="Clear the search" aria-label="Clear the search" onClick={() => setSearch('')}>
                      <X />
                    </button>
                  )}
                </label>
                {(library === 'Titles' || library === 'Mine' || searching) && (
                  <div role="group" aria-label="A ready title" className="flex gap-0.5">
                    {[false, true].map((v) => (
                      <button key={String(v)} type="button" aria-pressed={replacing === v} onClick={() => setReplacing(v)} title={v ? 'A ready title takes the place of everything here' : 'A ready title comes in as one more layer'} className="ms-tab">
                        {v ? 'Replace all' : 'Add as a layer'}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className={`ms-content custom-scrollbar ${list ? 'ms-list' : ''}`}>
                {searching ? (
                  hits.length ? (
                    hits.map((k) => (
                      <React.Fragment key={k.id}>
                        <h4>
                          {k.label} <span>{k.cards.length}</span>
                        </h4>
                        <div className={listed(k.id) ? 'ms-rows' : 'ms-cards'}>{k.cards}</div>
                      </React.Fragment>
                    ))
                  ) : (
                    <p>Nothing here is called “{search.trim()}”.</p>
                  )
                ) : (
                  <>
                    {library === 'Media' && (
                      <div className="ms-rows">
                        <button type="button" className="ms-row" onClick={() => footage.current?.click()}>
                          <Plus />
                          Videos or pictures
                        </button>
                        <button type="button" className="ms-row" title="Stores the full video in this profile and reads it as it plays" onClick={() => linkedInput.current?.click()}>
                          <Link2 />
                          Link a long video
                        </button>
                        <button type="button" className="ms-row" onClick={() => void openDemo()}>
                          <Film />
                          Horizon sample
                        </button>
                      </div>
                    )}
                    {library === 'Audio' && (
                      <div className="ms-rows">
                        <button type="button" className="ms-row" disabled={!layer} title="Import a sound: it plays under this, and the picked layer gets keys from it" onClick={() => sound.current?.click()}>
                          <Plus />
                          Import a sound, with keys
                        </button>
                        <label className="ms-row">
                          <input type="checkbox" checked={monitor} onChange={(ev) => setMonitor(ev.target.checked)} />
                          Hear it while playing
                        </label>
                      </div>
                    )}
                    {listed(library) && <h4>{library === 'Media' ? 'Layers here' : 'Made here'}</h4>}
                    {library === 'Effects' && made.length > 0 ? (
                      <>
                        <h4>Made with AI</h4>
                        <div className="ms-cards">{madeCards()}</div>
                        <h4>Dhvani's own</h4>
                        <div className="ms-cards">{engineCards()}</div>
                      </>
                    ) : (
                      <div className={listed(library) ? 'ms-rows' : 'ms-cards'}>{cardsOf(library)}</div>
                    )}
                    {library === 'Effects' && made.length === 0 && <p>Missing one? Ask Claude or another AI app to make it: it is kept here for every project.</p>}
                    {library === 'Mine' && mine.length === 0 && <p>Titles you keep show here and in Titles › Mine: Save or export, then Keep in My animations. An AI app can keep one here too.</p>}
                    {library === 'Audio' && <p>Mute A1 on the timeline to export without the sound.</p>}
                  </>
                )}
              </div>
            </div>
          )}
        </aside>
        <section aria-label="Viewer" className="ms-view">
          <div className="vphead ms-head-bar">
            <b>Viewer</b>
            <span className="flex-1" />
            <span className="ms-wide-only ms-title-mid">{comp.name || title || 'Motion'}</span>
            <PlainSelect className="w-[68px]" aria-label="Viewer zoom" title="How big the picture is shown" menuWidth={100} value={zoom} onChange={(e) => Z(+e.target.value)}>
              {[1, 0.5, 0.75, 1.25, 1.5, 2].map((v) => (
                <option key={v} value={v}>
                  {v === 1 ? 'Fit' : v * 100 + '%'}
                </option>
              ))}
            </PlainSelect>
            <PlainSelect className="w-[80px]" aria-label="Preview quality" title="Preview quality: a lower one plays smoother. Exports are always full." menuWidth={110} value={proxy} onChange={(ev) => setProxy(Number(ev.target.value))}>
              <option value={1}>Full</option>
              <option value={0.5}>Half</option>
              <option value={0.25}>Quarter</option>
            </PlainSelect>
            {backdrop && (
              <button type="button" aria-pressed={behind} aria-label="Show the video behind" title={behind ? 'The video is shown behind: click for the title alone' : 'Show the video behind the title'} onClick={() => setBehind(!behind)} className={`${chip} w-6`}>
                <Film className="w-3.5 h-3.5" />
              </button>
            )}
            {!linked && (
              <button type="button" aria-pressed={warm} aria-label="Cache frames" title="Cache: gets the coming frames ready while paused, up to 64 MB" onClick={() => setWarm(!warm)} className={`${chip} w-6 gap-1 ${warm ? 'w-auto! px-1.5' : ''}`}>
                <Database className="w-3.5 h-3.5" />
                {warm && (
                  <span ref={cacheStatus} className="text-[11px] whitespace-nowrap tabular-nums min-w-[10ch] text-left">
                    {ram.current.size} frames
                  </span>
                )}
              </button>
            )}
            <button type="button" aria-pressed={showHandles} aria-label="Transform handles" title="Transform handles on the picture" onClick={() => handle(!showHandles)} className={`${chip} w-6`}>
              <Move className="w-3.5 h-3.5" />
            </button>
            <button type="button" aria-pressed={twoViews} aria-label="Two viewers" title={twoViews ? 'One viewer' : 'Two viewers: the picked node at the left, the finished picture at the right'} onClick={flipViews} className={`${chip} w-6`}>
              <Columns2 className="w-3.5 h-3.5" />
            </button>
            <button type="button" aria-pressed={guides} aria-label="Safe guides" title="Safe guides" onClick={() => guide(!guides)} className={`${chip} w-6`}>
              <ScanLine className="w-3.5 h-3.5" />
            </button>
            <button type="button" aria-label="Picture only" title="Picture only (F)" onClick={() => full(!cinema)} className={`${chip} w-6`}>
              <Maximize className="w-3.5 h-3.5" />
            </button>
            <button type="button" aria-pressed={right} aria-label="Inspector" title={right ? 'Close the Inspector' : 'Open the Inspector'} onClick={() => showRight(!right)} className={`${chip} w-6`}>
              <PanelRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {pen && (
            <div className="ms-strip" role="status">
              <span>{pen.length ? `${pen.length} point${pen.length === 1 ? '' : 's'}` : 'Click on the picture to draw'}</span>
              <button type="button" disabled={pen.length < 3 || !layer || !handles || Boolean(layer.threeD)} title="Close it and keep only what is inside, on the picked layer" onClick={penMask}>
                Use as a mask
              </button>
              <button type="button" disabled={pen.length < 2} title="A new line layer along it" onClick={penPath}>
                Make a line
              </button>
              <button type="button" onClick={() => setPen(null)}>
                Cancel
              </button>
            </div>
          )}
          <div className="flex-1 min-h-0 min-w-0 flex">
          {twoViews && !cinema && <NodeView comp={nodeComp} t={t} name={nodeName} onClose={flipViews} />}
          <div ref={viewBox} className="ms-stage flex-1 min-h-0 min-w-0 overflow-hidden flex items-center justify-center relative">
            <div className="ms-picture relative shrink-0" style={{ width: viewW, height: viewH }}>
              {shownBehind && <BehindVideo backdrop={shownBehind} t={t} playing={playing} />}
              <canvas ref={canvas} width={Math.round(viewW * proxy)} height={Math.round(viewH * proxy)} className="relative block rounded w-full h-full" />

              {guides && <div className="ms-guide" />}
              {pen && (
                <svg
                  className="absolute inset-0 z-10 cursor-crosshair"
                  width={viewW}
                  height={viewH}
                  onPointerDown={(ev) => {
                    const b = ev.currentTarget.getBoundingClientRect();
                    setPen([...pen, [(ev.clientX - b.left) / k, (ev.clientY - b.top) / k]]);
                  }}
                >
                  <polyline points={pen.map(([x, y]) => [x * k, y * k].join(',')).join(' ')} fill="none" stroke="#8f9af5" />
                  {pen.map(([x, y], i) => (
                    <circle key={i} cx={x * k} cy={y * k} r={4} fill="#fff" />
                  ))}
                </svg>
              )}
              {handles && showHandles && !layer?.locked && !playing && !cinema && (
                <svg
                  width={viewW}
                  height={viewH}
                  className="absolute inset-0"
                  onPointerMove={(e) => {
                    const d = dragging.current;
                    if (!d || !layer) return;
                    const dx = (e.clientX - d.x) / k;
                    const dy = (e.clientY - d.y) / k;
                    const next = [d.pos[0] + dx, d.pos[1] + dy, ...(d.pos.length > 2 ? [d.pos[2]] : [])];
                    if (snap && !layer.parent && !layer.threeD) {
                      for (const [i, length] of [comp.w, comp.h].entries()) {
                        const nearest = [0, length / 2, length].find((n) => Math.abs(n - next[i]) * k < 7);
                        if (nearest !== undefined) next[i] = nearest;
                      }
                    }
                    const raw = layer.transform?.position;
                    const keyed = isKeyed(raw as never);
                    // Moves the layer in its parent's space: fine for unparented layers; parented ones move by the same amount.
                    onChange(
                      applyOps(comp, [
                        keyed
                          ? { op: 'key', layer: layer.id, path: 'transform.position', t: lt(layer), v: next }
                          : { op: 'set', layer: layer.id, path: 'transform.position', value: next },
                      ]),
                    );
                  }}
                  onPointerUp={() => (dragging.current = null)}
                  style={{ pointerEvents: 'none' }}
                >
                  {layer && !layer.threeD && (
                    <WayOverlay comp={comp} layer={layer} parent={hungOn} k={k} at={lt(layer)} onStart={remember} onOps={(ops) => onChange(applyOps(comp, ops))} onGo={seek} />
                  )}
                  {layer?.pin?.joints?.map((j, i) => {
                    const off = propAt(j.offset, [0, 0], { t: lt(layer) });
                    return (
                      <circle
                        key={'joint' + i}
                        fill="#fb923c"
                        stroke="white"
                        r={6}
                        cx={(j.point[0] + off[0]) * k}
                        cy={(j.point[1] + off[1]) * k}
                        style={{ pointerEvents: 'all', cursor: 'move' }}
                        onPointerDown={(ev) => {
                          ev.currentTarget.setPointerCapture(ev.pointerId);
                          remember();
                        }}
                        onPointerMove={(ev) => {
                          if (!ev.currentTarget.hasPointerCapture(ev.pointerId)) return;
                          const rect = ev.currentTarget.ownerSVGElement!.getBoundingClientRect();
                          const path = 'pin.joints.' + i + '.offset';
                          const v = [(ev.clientX - rect.left) / k - j.point[0], (ev.clientY - rect.top) / k - j.point[1]];
                          onChange(applyOps(comp, [{ op: 'key', layer: layer.id, path, t: lt(layer), v }]));
                        }}
                      />
                    );
                  })}
                  {layer?.pin &&
                    (['tl', 'tr', 'br', 'bl'] as const).map((corner, i) => {
                      const prop = layer.pin![corner];
                      const value = propAt(prop, pinDefs(comp)[i].def as number[], { t: lt(layer) });
                      return (
                        <circle
                          key={corner}
                          cx={value[0] * k}
                          cy={value[1] * k}
                          r={8}
                          fill="#2dd4bf"
                          style={{ pointerEvents: 'all', cursor: 'move' }}
                          onPointerDown={(ev) => {
                            ev.currentTarget.setPointerCapture(ev.pointerId);
                            remember();
                          }}
                          onPointerMove={(ev) => {
                            if (!ev.currentTarget.hasPointerCapture(ev.pointerId)) return;
                            const bounds = ev.currentTarget.ownerSVGElement!.getBoundingClientRect();
                            const v = [(ev.clientX - bounds.left) / k, (ev.clientY - bounds.top) / k];
                            const path = 'pin.' + corner;
                            onChange(
                              applyOps(comp, [
                                isKeyed(prop)
                                  ? { op: 'key', layer: layer.id, path, t: lt(layer), v }
                                  : { op: 'set', layer: layer.id, path, value: v },
                              ]),
                            );
                          }}
                        />
                      );
                    })}
                  {editablePath &&
                    layer &&
                    editablePath.v.map(([x, y], i) => {
                      const matrix = affine(handles.matrix);
                      const [a, b, c, d, tx, ty] = matrix;
                      const screen = (px: number, py: number) => [(a * px + c * py + tx) * k, (b * px + d * py + ty) * k];
                      const [cx, cy] = screen(x, y);
                      return (
                        <g key={i}>
                          {(['i', 'o', 'v'] as const).map((part) => {
                            const [ox, oy] = part === 'v' ? [0, 0] : (editablePath[part]?.[i] ?? [0, 0]);
                            const [hx, hy] = screen(x + ox, y + oy);
                            return (
                              <g key={part}>
                                {part !== 'v' && <line x1={cx} y1={cy} x2={hx} y2={hy} stroke="#eab308" />}
                                <circle
                                  cx={hx}
                                  cy={hy}
                                  r={part === 'v' ? 5 : 3}
                                  style={{ pointerEvents: 'all', cursor: 'move' }}
                                  fill={part === 'v' ? '#fde68a' : '#fb923c'}
                                  onPointerDown={(ev) => {
                                    ev.currentTarget.setPointerCapture(ev.pointerId);
                                    remember();
                                  }}
                                  onPointerMove={(ev) => {
                                    if (!ev.currentTarget.hasPointerCapture(ev.pointerId)) return;
                                    const bounds = ev.currentTarget.ownerSVGElement!.getBoundingClientRect();
                                    const px = (ev.clientX - bounds.left) / k,
                                      py = (ev.clientY - bounds.top) / k;
                                    const [u, v, r, s, f, g] = invertAffine(matrix);
                                    const X = u * px + r * py + f,
                                      Y = v * px + s * py + g;
                                    const path = structuredClone(editablePath);
                                    if (part === 'v' && ev.altKey) {
                                      path.o[i] = [X - x, Y - y];
                                      path.i[i] = [x - X, y - Y];
                                    } else path[part][i] = part === 'v' ? [X, Y] : [X - x, Y - y];
                                    onChange(
                                      applyOps(comp, [
                                        isKeyed(rawPath ?? undefined)
                                          ? { op: 'key', layer: layer.id, path: pathName, t: lt(layer), v: path }
                                          : { op: 'set', layer: layer.id, path: pathName, value: path },
                                      ]),
                                    );
                                  }}
                                />
                              </g>
                            );
                          })}
                        </g>
                      );
                    })}
                  {handles.axes?.map(([x, y], i) => {
                    const ax = handles.anchor[0] * k,
                      ay = handles.anchor[1] * k;
                    const dx = i === 2 && Math.hypot(x * k - ax, y * k - ay) < 12 ? -36 : x * k - ax;
                    const dy = i === 2 && Math.hypot(x * k - ax, y * k - ay) < 12 ? 36 : y * k - ay;
                    const color = ['#fb7185', '#4ade80', '#60a5fa'][i];
                    return (
                      <g key={i}>
                        <line x1={ax} y1={ay} x2={ax + dx} y2={ay + dy} stroke={color} strokeWidth={2} />
                        <text x={ax + dx + 8} y={ay + dy + 3} fill={color} fontSize={11}>
                          {'XYZ'[i]}
                        </text>
                        <circle
                          cx={ax + dx}
                          cy={ay + dy}
                          r={5}
                          fill={color}
                          style={{ pointerEvents: 'all', cursor: 'move' }}
                          onPointerDown={(ev) => {
                            const el = ev.currentTarget;
                            el.setPointerCapture(ev.pointerId);
                            const sx = ev.clientX,
                              sy = ev.clientY;
                            const raw = layer!.transform?.position;
                            const position = propAt(raw, [comp.w / 2, comp.h / 2, 0], { t: lt(layer) }).slice();
                            position[2] ??= 0;
                            remember();
                            el.onpointermove = (move) => {
                              if (!el.hasPointerCapture(move.pointerId)) return;
                              const next = position.slice();
                              next[i] += (((move.clientX - sx) * dx + (move.clientY - sy) * dy) / Math.max(1, dx * dx + dy * dy)) * comp.w * 0.09;
                              onChange(
                                applyOps(comp, [
                                  isKeyed(raw)
                                    ? { op: 'key', layer: layer!.id, path: 'transform.position', t: lt(layer), v: next }
                                    : { op: 'set', layer: layer!.id, path: 'transform.position', value: next },
                                ]),
                              );
                            };
                            el.onlostpointercapture = () => {
                              el.onpointermove = null;
                            };
                          }}
                        />
                      </g>
                    );
                  })}
                  <polygon
                    points={handles.corners.map(([x, y]) => `${x * k},${y * k}`).join(' ')}
                    fill="none"
                    stroke="#8f9af5"
                    strokeDasharray="4 3"
                  />
                  <circle
                    cx={handles.anchor[0] * k}
                    cy={handles.anchor[1] * k}
                    r={7}
                    fill="#8f9af5"
                    stroke="#fff"
                    style={{ pointerEvents: 'all', cursor: 'move' }}
                    onPointerDown={(e) => {
                      (e.currentTarget.ownerSVGElement as SVGSVGElement).style.pointerEvents = 'all';
                      (e.target as Element).setPointerCapture(e.pointerId);
                      remember();
                      dragging.current = {
                        x: e.clientX,
                        y: e.clientY,
                        pos: propAt(layer!.transform?.position, [comp.w / 2, comp.h / 2], { t: lt(layer) }) as number[],
                      };
                    }}
                  />
                </svg>
              )}
            </div>
            {errors.current.size > 0 && (
              <div className="absolute left-2 bottom-2 text-[11px] text-rose-300 bg-black/60 rounded px-2 py-1">
                Expression: {[...errors.current][0]}
              </div>
            )}
          </div>
          </div>
          <div className="ms-transport" onDoubleClick={(e) => e.stopPropagation()}>
            <div
              role="presentation"
              title="Click or drag to move the playhead"
              className="relative h-5 cursor-default touch-none"
              onPointerDown={(e) => {
                const box = e.currentTarget.getBoundingClientRect();
                const at = (x: number) => seek((clamp(x - box.left, 0, box.width) / Math.max(1, box.width)) * comp.duration);
                const from = e.clientX;
                at(from);
                drag(e, (dx) => at(from + dx));
              }}
            >
              <span aria-hidden="true" className="ms-scrub">
                <u style={{ width: (t / comp.duration) * 100 + '%' }} />
                {layer && layerKeyTimes(layer).slice(0, 120).map((k) => <i key={k} style={{ left: (k / comp.duration) * 100 + '%' }} />)}
                <b style={{ left: (t / comp.duration) * 100 + '%' }} />
              </span>
            </div>
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 h-[30px]">
              <code>{clock(t, comp.fps)}</code>
              <span role="group" aria-label="Play" className="flex items-center gap-1 text-slate-300">
                <button type="button" aria-pressed={Boolean(comp.loop)} title="Loop" aria-label="Loop" onClick={() => setComp({ loop: !comp.loop })}>
                  <Repeat2 />
                </button>
                <button type="button" title="Go to the start (Home)" aria-label="Go to the start" onClick={() => seek(0)}>
                  <SkipBack />
                </button>
                <button type="button" title="Previous frame (←)" aria-label="Previous frame" onClick={() => seek(t - 1 / comp.fps)}>
                  <StepBack />
                </button>
                <button type="button" title={playing ? 'Pause (Space)' : 'Play (Space)'} aria-label={playing ? 'Pause' : 'Play'} onClick={toggle} className="ms-play">
                  {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
                </button>
                <button type="button" title="Next frame (→)" aria-label="Next frame" onClick={() => seek(t + 1 / comp.fps)}>
                  <StepForward />
                </button>
                <button type="button" title="Go to the end (End)" aria-label="Go to the end" onClick={() => seek(comp.duration - 1 / comp.fps)}>
                  <SkipForward />
                </button>
                <button type="button" aria-pressed={monitor} title={monitor ? 'Sound on' : audioPreview.current || linked || hasSound ? 'Sound off' : 'No sound here yet: click to import one'} aria-label="Sound" onClick={() => (audioPreview.current || linked || hasSound ? setMonitor(!monitor) : sound.current?.click())}>
                  {monitor ? <Volume2 /> : <VolumeX />}
                </button>
              </span>
              <code className="ms-wide-only justify-self-end text-slate-400" title="How long this motion is">
                {clock(comp.duration, comp.fps)}
              </code>
            </div>
          </div>
        </section>
        <section aria-label="Below the picture" className="ms-bottom" data-tall={tall && right} hidden={cinema}>
          <div className="ms-size" title="Drag to make this taller or shorter" onPointerDown={(e) => drag(e, (_, y) => H(clamp(height - y, 185, innerHeight * 0.62)))} />
          {/* The Fusion page's strip: what a click adds, and which panels are open under it */}
          <div className="ms-tools">
            <div role="toolbar" aria-label="Add a layer" className="ms-actions">
              {(Object.keys(LAYER_TEMPLATES) as string[]).map((name) => {
                const Icon = ADD_ICONS[name] ?? Shapes;
                return (
                  <button key={name} type="button" title={`${ADD_NAMES[name] ?? name}: add one`} aria-label={`Add ${name}`} onClick={() => addLayer(LAYER_TEMPLATES[name])}>
                    <Icon />
                  </button>
                );
              })}
              <i aria-hidden="true" />
              <button type="button" title="Draw a path or a mask on the picture" aria-label="Draw a path or a mask" aria-pressed={Boolean(pen)} onClick={() => setPen(pen ? null : [])}>
                <PenTool />
              </button>
              <button type="button" title="Add videos, pictures or 3D models (.glb)" aria-label="Add videos, pictures or 3D models (.glb)" onClick={() => footage.current?.click()}>
                <ImageIcon />
              </button>
            </div>
            <span className="flex-1" />
            <div role="group" aria-label="Panels under the picture" className="flex gap-0.5">
              {(
                [
                  ['Nodes', Workflow, 'every layer, its effects and how they join'],
                  ['Color', Palette, "the picked layer's colour"],
                  ['Keyframes', Diamond, 'every layer in time, and its keyframes'],
                  ['Spline', ChartSpline, 'how one keyframe moves into the next'],
                ] as const
              ).map(([id, Icon, hint]) => {
                const on = leftView === id || rightView === id;
                return (
                  <button key={id} type="button" aria-pressed={on} title={`${id}: ${hint}${on ? ' · click to put it away' : ''}`} onClick={() => flipPane(id)} className="ms-tab">
                    <Icon />
                    {id}
                  </button>
                );
              })}
            </div>
          </div>
          {newest && (
            <div className="ms-strip" role="status">
              <span>
                {newest.name} came in as {newest.parts} layer{newest.parts === 1 ? '' : 's'}, on one that moves them all.{newest.left.length > 0 && ` Left out: ${newest.left.join('; ')}.`}
              </span>
              <button type="button" title="The whole drawing as a picture that cannot be taken apart" onClick={() => void asOnePicture()}>
                Keep it as one picture
              </button>
              <button type="button" onClick={() => setCameIn(null)}>
                OK
              </button>
            </div>
          )}
          <div className="ms-panes">
            {leftView && (
              <div className="ms-pane" role="region" aria-label={leftView} style={rightView ? { width: split2 * 100 + '%' } : { flex: 1 }}>
                <div className="ms-pane-head">
                  <b>{leftView}</b>
                  {leftView === 'Nodes' ? (
                    <div role="group" aria-label="Which nodes" className="flex gap-0.5">
                      <button type="button" className="ms-tab" aria-pressed={!wholeGraph} title="Every layer as a chain of nodes" onClick={() => setWholeGraph(false)}>
                        Layers
                      </button>
                      <button type="button" className="ms-tab" aria-pressed={wholeGraph} title="Effects, merges and mattes on the finished picture, wired by hand" onClick={() => setWholeGraph(true)}>
                        Finished picture
                      </button>
                    </div>
                  ) : null}
                  <span className="flex-1" />
                  {leftView === 'Nodes' && !wholeGraph && (
                    <PlainSelect className="w-[128px]" aria-label="Add an effect to the picked layer" value="" disabled={!layer} onChange={(e) => addEffect(e.target.value)}>
                      <option value="">+ Effect node</option>
                      {effectChoices}
                    </PlainSelect>
                  )}
                  {(leftView === 'Color' || wholeGraph) && (
                <PlainSelect className="w-[150px]" aria-label="Active layer" value={sel ?? ''} onChange={(e) => selectLayer(e.target.value)}>
                  <option value="">Pick a layer</option>
                  {comp.layers.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name || x.id}
                    </option>
                  ))}
                </PlainSelect>
                  )}
                </div>
                {leftView === 'Color' ? (
                  !layer ? (
                    <p>Pick a layer.</p>
                  ) : layer.locked ? (
                    <p>This layer is locked: unlock it in Keyframes.</p>
                  ) : (
                    <Grade l={layer} local={lt(layer)} commit={commit} />
                  )
                ) : wholeGraph ? (
                  layer ? (
                    <FlowEditor comp={comp} layer={layer} save={(flow) => commit([{ op: 'comp', set: { flow } }])} />
                  ) : (
                    <p>Pick a layer.</p>
                  )
                ) : (
                  <LayerGraph
                    comp={comp}
                    picked={sel}
                    colorOf={layerColor}
                    commit={commit}
                    onPick={(id, part) => {
                      if (id !== sel) selectLayer(id);
                      showHist(false);
                      const l = comp.layers.find((x) => x.id === id);
                      setTab(part === 'effect' ? 'Effects' : part === 'source' && l?.text ? 'Text' : 'Layer');
                    }}
                    onView={setViewed}
                    say={setNote}
                    onAddEffect={(type, l) => addEffect(type, [l])}
                    onDeleteLayer={(l) => {
                      commit([{ op: 'removeLayer', layer: l.id }]);
                      if (!l.locked) selectLayer(comp.layers.find((x) => x !== l)?.id ?? null);
                    }}
                  />
                )}
              </div>
            )}
            {leftView && rightView && (
              <div
                className="ms-splitter"
                title="Drag to give one side more room"
                onPointerDown={(e) => {
                  const wide = e.currentTarget.parentElement!.clientWidth;
                  drag(e, (x) => setSplit2(clamp(split2 + x / wide, 0.2, 0.7)));
                }}
              />
            )}
            {rightView && (
              <div className="ms-pane" role="region" aria-label={rightView} style={{ flex: 1 }} ref={bottomBox}>
                <div className="ms-pane-head">
                  <b>{rightView}</b>
                  <span className="flex-1" />
            {selected.length > 1 ? (
              <div className="ms-actions">
                <span className="text-[11px] text-slate-300 px-1">{selected.length} layers</span>
                <button type="button" className="ms-tab" onClick={() => commit(selected.map((item) => ({ op: 'duplicate', layer: item.id })))}>
                  Duplicate
                </button>
                <button type="button" className="ms-tab" onClick={() => commit(selected.map((item) => ({ op: 'set', layer: item.id, path: 'hidden', value: !item.hidden })))}>
                  Show or hide
                </button>
                <button type="button" className="ms-tab" onClick={() => setSelection([])}>
                  Clear
                </button>
              </div>
            ) : (
              <div className="ms-actions">
                <button type="button" title="Split at the playhead (B)" aria-label="Split" disabled={!layer} onClick={split}>
                  <Scissors />
                </button>
                <button type="button" title="Keyframe here (K)" aria-label="Keyframe here" disabled={!layer} onClick={keyAt}>
                  <Diamond />
                </button>
                <button type="button" title="Marker here (M)" aria-label="Marker here" onClick={marker}>
                  <Bookmark />
                </button>
                <button type="button" title={snap ? 'Snap: on' : 'Snap: off'} aria-label="Snap" aria-pressed={snap} onClick={() => setSnap(!snap)}>
                  <Magnet />
                </button>
                <i aria-hidden="true" />
                <button type="button" title="Layer up" aria-label="Layer up" disabled={!layer} onClick={() => layer && commit([{ op: 'moveLayer', layer: layer.id, index: Math.max(0, comp.layers.indexOf(layer) - 1) }])}>
                  <ArrowUp />
                </button>
                <button type="button" title="Layer down" aria-label="Layer down" disabled={!layer} onClick={() => layer && commit([{ op: 'moveLayer', layer: layer.id, index: comp.layers.indexOf(layer) + 1 }])}>
                  <ArrowDown />
                </button>
                <button type="button" title="Duplicate (Ctrl + D)" aria-label="Duplicate" disabled={!layer} onClick={() => layer && commit([{ op: 'duplicate', layer: layer.id }])}>
                  <Copy />
                </button>
                <button
                  type="button"
                  title="Delete (Del)"
                  aria-label="Delete"
                  disabled={!layer}
                  onClick={() => {
                    if (!layer) return;
                    commit([{ op: 'removeLayer', layer: layer.id }]);
                    if (!layer.locked) selectLayer(comp.layers.find((x) => x !== layer)?.id ?? null);
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            )}
                  <span className="flex-1" />
                  <div className="ms-actions">
                    {rightView === 'Keyframes' ? (
                      <>
                  <button type="button" title="Zoom out" aria-label="Zoom out" onClick={() => TZ(Math.max(1, timelineZoom - 1))}>
                    <ZoomOut />
                  </button>
                  <input type="range" style={filled(timelineZoom, 1, 10)} min={1} max={10} aria-label="Timeline zoom" value={timelineZoom} onChange={(e) => TZ(+e.target.value)} />
                  <button type="button" title="Zoom in" aria-label="Zoom in" onClick={() => TZ(Math.min(10, timelineZoom + 1))}>
                    <ZoomIn />
                  </button>
                      </>
                    ) : (
                <PlainSelect className="w-[150px]" aria-label="Active layer" value={sel ?? ''} onChange={(e) => selectLayer(e.target.value)}>
                  <option value="">Pick a layer</option>
                  {comp.layers.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name || x.id}
                    </option>
                  ))}
                </PlainSelect>
                    )}
                  </div>
                </div>
                {rightView === 'Spline' ? (
            <SplineEditor
              comp={comp}
              layer={layer}
              tracks={layerTracks}
              t={t}
              picked={selProp}
              onPick={(q) => setSelProp({ base: '', ...q })}
              commit={commit}
              onSeek={seek}
              onGrab={() => (lastEdit.current = { on: '', at: 0 })}
            />
                ) : (
            <div className="ms-roll" style={{ ['--row' as string]: clamp((height - 71) / 5, 33, 56) + 'px' }}>
              <div style={{ width: labelWidth + tlW, position: 'relative' }}>
                <div className="ms-head">
                  <code style={{ width: labelWidth }}>{clock(t, comp.fps)}</code>
                  <div className="ms-ruler" style={{ width: tlW }} onPointerDown={scrub}>
                    <Ticks duration={comp.duration} fps={comp.fps} width={spanW} timeX={timeX} />
                    {markers.map((x) => (
                      <b key={x} style={{ left: timeX(x) }} />
                    ))}
                  </div>
                </div>
                <div className="ms-needle" style={{ left: labelWidth + timeX(t) }} />
                {hears && lanes && <SoundLanes comp={comp} hears={hears} layer={layer} labelWidth={labelWidth} width={tlW} timeX={timeX} commit={commit} onScrub={scrub} onGo={seek} />}
                {comp.layers.map((l, i) => {
                  const keyed = animatedPaths(l);
                  const color = layerColor(l);
                  return (
                    <div
                      key={l.id}
                      onDragOver={(ev) => ev.preventDefault()}
                      onDrop={(ev) => {
                        const code = ev.dataTransfer.getData('application/x-motion-effect');
                        if (code) addEffect(code, [l]);
                        const from = ev.dataTransfer.getData('application/x-dhvani-layer');
                        if (from) commit([{ op: 'moveLayer', layer: from, index: i }]);
                      }}
                    >
                      <div className="ms-track">
                        <div
                          draggable={!l.locked}
                          onDragStart={(e) => e.dataTransfer.setData('application/x-dhvani-layer', l.id)}
                          className={'ms-label ' + (selected.includes(l) ? 'ms-selected' : '')}
                              title={`${l.threeD ? '3D ' : ''}${nice(l.type)} layer: click to pick it (Ctrl + click: more than one), drag to move it up or down`}
                          style={{ width: labelWidth }}
                          onClick={(e) => {
                            if (e.ctrlKey || e.metaKey) {
                              if (l.id !== sel) setSelection((ids) => (ids.includes(l.id) ? ids.filter((x) => x !== l.id) : [...ids, l.id]));
                            } else selectLayer(l.id);
                          }}
                        >
                          <button
                            disabled={!keyed.length}
                            title="Show its keyframes"
                              aria-label="Show its keyframes"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (sel !== l.id) selectLayer(l.id);
                              expand(sel !== l.id || !expanded);
                            }}
                          >
                            {expanded && sel === l.id ? <ChevronDown /> : <ChevronRight />}
                          </button>
                          <span className="ms-badge">V{comp.layers.length - i}</span>
                          
                          <b>{l.name || l.id}</b>
                          <button
                            title={l.locked ? 'Unlock' : 'Lock'}
                              aria-label={l.locked ? 'Unlock' : 'Lock'}
                            onClick={(e) => {
                              e.stopPropagation();
                              commit([{ op: 'set', layer: l.id, path: 'locked', value: !l.locked }]);
                            }}
                          >
                            {l.locked ? <Lock /> : <LockOpen />}
                          </button>
                          <button
                            title={l.hidden ? 'Show' : 'Hide'}
                              aria-label={l.hidden ? 'Show' : 'Hide'}
                            onClick={(e) => {
                              e.stopPropagation();
                              commit([{ op: 'set', layer: l.id, path: 'hidden', value: !l.hidden }]);
                            }}
                          >
                            {l.hidden ? <EyeOff /> : <Eye />}
                          </button>
                        </div>
                        <div className="ms-lane" style={{ width: tlW }} onPointerDown={scrub}>
                          <div
                            className={'ms-clip ' + (selected.includes(l) ? 'ms-chosen' : '')}
                            data-cued={l.cue ? '' : undefined}
                            style={{
                              left: timeX(l.in ?? 0),
                              width: Math.max(2, timeX(l.out ?? comp.duration) - timeX(l.in ?? 0)),
                              ['--of' as string]: color,
                              opacity: l.hidden ? 0.4 : 1,
                            }}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              slide(e, l);
                            }}
                          >
                            {l.image?.src?.startsWith('data:image/webp;base64,') && <Filmstrip src={l.image.src} />}
                            <span>
                              {l.name || l.id}
                              {hasExpression(l) && <em title="Moved by an expression or by letters coming in">ƒ</em>}
                            </span>
                            <i onPointerDown={(e) => slide(e, l, 'start')} />
                            <i onPointerDown={(e) => slide(e, l, 'end')} />
                          </div>
                          {(!expanded || l.id !== sel) && layerKeyTimes(l).slice(0, 200).map((at) => <b key={at} className="ms-kf" style={{ left: timeX(at) }} />)}
                        </div>
                      </div>
                      {expanded &&
                        l.id === sel &&
                        keyed.map(({ path, keys }) => (
                          <div key={path} className={`flex items-center h-5 ${selProp?.path === path ? 'bg-violet-500/10' : ''}`}>
                            <button
                              type="button"
                              style={{ width: labelWidth }}
                              onClick={() => setSelProp({ base: '', path })}
                              className="ms-path shrink-0 pl-5 pr-1 text-left text-[10.5px] text-slate-400 truncate cursor-default"
                            >
                              {nicePath(path, l)}
                            </button>
                            <div
                              className="relative h-4"
                              style={{ width: tlW }}
                              onPointerMove={(e) => {
                                const d = keyDrag.current;
                                if (!d || l.locked) return;
                                const nt = Math.max(0, d.from + (((e.clientX - d.x0) / spanW) * comp.duration) / (l.stretch || 1));
                                const snapped = Math.round(nt * comp.fps) / comp.fps;
                                const raw = getAt(l, d.path) as { k: Key<unknown>[] };
                                const key = raw.k.find((kk) => Math.abs(kk.t - d.from) < 1e-6);
                                if (!key || Math.abs(snapped - d.from) < 1e-6) return;
                                onChange(
                                  applyOps(comp, [{ op: 'moveKey', layer: l.id, path: d.path, t: d.from, to: snapped }]),
                                );
                                keyDrag.current = { ...d, from: snapped, x0: e.clientX - ((nt - snapped) / comp.duration) * spanW };
                                setSelProp({ base: '', path: d.path, t: snapped });
                              }}
                              onPointerUp={() => (keyDrag.current = null)}
                            >
                              {keys.map((kk) => {
                                const x = timeX(kk.t * (l.stretch || 1) + (l.start ?? 0));
                                const on = selProp?.path === path && selProp.t !== undefined && Math.abs(selProp.t - kk.t) < 1e-6;
                                return (
                                  <span
                                    key={kk.t}
                                    title={`${kk.t.toFixed(2)} s · ${JSON.stringify(kk.v).slice(0, 40)} · ${Array.isArray(kk.e) ? 'Curve' : typeof kk.e === 'object' ? ('spring' in kk.e ? 'Spring' : 'Bounce') : nice(kk.e ?? 'linear')}\nDrag to move it · double-click to take it away`}
                                    onPointerDown={(e) => {
                                      e.stopPropagation();
                                      (e.currentTarget.parentElement as Element).setPointerCapture(e.pointerId);
                                      remember();
                                      keyDrag.current = { layer: l.id, path, from: kk.t, x0: e.clientX };
                                      setSelProp({ base: '', path, t: kk.t });
                                    }}
                                    onDoubleClick={() => commit([{ op: 'unkey', layer: l.id, path, t: kk.t }])}
                                    className={`absolute top-0.5 w-3 h-3 -ml-1.5 rotate-45 ${kk.e === 'hold' ? 'rounded-none' : 'rounded-[2px]'} ${on ? 'bg-amber-300' : 'bg-amber-500/80'} cursor-ew-resize`}
                                    style={{ left: x }}
                                  />
                                );
                              })}
                            </div>
                          </div>
                        ))}
                    </div>
                  );
                })}
                {comp.soundtrack && (
                  <div className="ms-track">
                    <div className="ms-label" style={{ width: labelWidth }}>
                      <span className="ms-badge">A1</span>
                      <b>{comp.soundtrack.name}</b>
                      <button
                        title="Mute soundtrack"
                        onClick={() => commit([{ op: 'comp', set: { soundtrack: { ...comp.soundtrack!, muted: !comp.soundtrack?.muted } } }])}
                      >
                        {comp.soundtrack.muted ? <VolumeX /> : <Volume2 />}
                      </button>
                      <button title="Remove soundtrack" onClick={() => commit([{ op: 'comp', set: { soundtrack: undefined } }])}>
                        <X />
                      </button>
                    </div>
                    <div className="ms-lane" style={{ width: tlW }} onPointerDown={scrub}>
                      <svg
                        width={spanW}
                        height="100%"
                        viewBox={'0 0 ' + comp.duration * comp.soundtrack.fps + ' 200'}
                        preserveAspectRatio="none"
                        style={{ marginLeft: LANE_PAD, background: '#19433e', opacity: comp.soundtrack.muted ? 0.4 : 1 }}
                      >
                        <path
                          stroke="#5fcead"
                          strokeWidth=".72"
                          d={comp.soundtrack.levels.map((v, i) => 'M' + i + ' ' + (100 - v) + 'v' + 2 * v).join(' ')}
                        />
                      </svg>
                    </div>
                  </div>
                )}
              </div>
            </div>
                )}
              </div>
            )}
          </div>
        </section>
        <aside aria-label="Inspector" className="ms-ins" data-tall={tall} hidden={!right || cinema}>
          <div className="ms-size" title="Drag to make the Inspector wider or narrower" onPointerDown={(e) => drag(e, (x) => RW(clamp(rightW - x, 310, innerWidth * 0.42)))} />
          <div className="vphead ms-head-bar">
            <b>{hist ? 'History' : many ? 'Layers' : layer && tab !== 'Motion' ? 'Layer' : 'Motion'}</b>
            <span className="flex-1" />
            <button type="button" aria-pressed={hist} aria-label="History" title={hist ? 'Back to the settings' : 'History: go back to an earlier step'} onClick={() => showHist(!hist)} className={`${chip} w-6`}>
              <History className="w-3.5 h-3.5" />
            </button>
            <button type="button" aria-pressed={tall} aria-label="Full height" title={tall ? 'Beside the picture only' : 'Full height, beside the timeline too'} onClick={() => setTall(!tall)} className={`${chip} w-6`}>
              <TallIcon tall={tall} className="w-4 h-4" />
            </button>
          </div>
          {hist ? (
            <div className="ms-content custom-scrollbar">
              <div className="ms-rows ms-steps">
                {[...history, comp, ...future]
                  .map((c, i, all) => {
                    const now = i === history.length;
                    return (
                      <button
                        key={i}
                        type="button"
                        className="ms-row"
                        aria-pressed={now}
                        data-ahead={i > history.length || undefined}
                        title={now ? 'Where you are now' : i > history.length ? 'Forward to here' : 'Back to here (Redo comes forward again)'}
                        onClick={() => {
                          if (now) return;
                          setHistory(all.slice(0, i));
                          redoStack(all.slice(i + 1));
                          restore(c);
                          showHist(true);
                        }}
                      >
                        <i aria-hidden="true" />
                        {i === 0 ? 'As it was opened' : (done.current.get(all[i - 1]) ?? 'Changed')}
                      </button>
                    );
                  })
                  .reverse()}
              </div>
              {!history.length && !future.length && <p>No changes yet.</p>}
            </div>
          ) : (
            <>
              {many && (
                <div className="ms-who">
                  <span aria-hidden="true">
                    <Layers />
                  </span>
                  <b className="flex-1 font-semibold">{selected.length} layers</b>
                </div>
              )}
              {layer && !many && (
                <div className="ms-who">
                  <span aria-hidden="true" style={{ ['--of' as string]: layerColor(layer) }}>
                    <LayerIcon />
                  </span>
                  <input
                    value={layer.name ?? ''}
                    placeholder={layer.id}
                    aria-label="Layer name"
                    title="The layer's name: type to rename"
                    onChange={(e) => commit([{ op: 'set', layer: layer.id, path: 'name', value: e.target.value || null }])}
                  />
                  <small>{layer.threeD ? '3D ' + nice(layer.type).toLowerCase() : nice(layer.type)}</small>
                </div>
              )}
              {!many && <InspectorTabs<Tab> label="Settings" tabs={tabs} value={tab} onChange={setTab} className="px-1" />}
              <div className="ms-settings custom-scrollbar">
                {many ? (
                  <SeveralCard key={selected.map((l) => l.id).join()} comp={comp} layers={selected} commit={commit} open={open} setOpen={setOpen} />
                ) : tab === 'Motion' ? (
                  <>
                  {layer && !layer.locked && <SoundCards comp={comp} layer={layer} hears={hears} commit={commit} open={open} setOpen={setOpen} />}
                  {!inside && <SettingsCard comp={comp} commit={commit} onShow={showSetting} open={open} setOpen={setOpen} />}
                  <Group open={open} setOpen={setOpen} id="motion" label="This motion">
                    <div className="ms-fields">
                      <span>Picture</span>
                      <span className="font-mono">
                        {comp.w} × {comp.h}
                      </span>
                      <span>Length</span>
                      <span className="flex items-center gap-1.5">
                        <NumIn label="Length in seconds" v={comp.duration} onV={(n) => setComp({ duration: Math.max(0.1, n) })} /> s
                      </span>
                      <span>Frame rate</span>
                      <span className="flex items-center gap-1.5">
                        <NumIn label="Frame rate" v={comp.fps} onV={(n) => setComp({ fps: Math.max(1, Math.round(n)) })} /> fps
                      </span>
                      <span>Loop</span>
                      <label>
                        <input type="checkbox" checked={Boolean(comp.loop)} onChange={(e) => setComp({ loop: e.target.checked })} />
                      </label>
                      <span title="Use WebGL for supported blends and shutter samples">GPU mix</span>
                      <label>
                        <input type="checkbox" checked={Boolean(comp.gpuComposite)} onChange={(e) => setComp({ gpuComposite: e.target.checked })} />
                      </label>
                    </div>
                  </Group>
                  </>
                ) : !layer ? null : layer.locked ? (
                  <button type="button" className="ms-wide" onClick={() => commit([{ op: 'set', layer: layer.id, path: 'locked', value: false }])}>
                    <LockOpen />
                    Unlock to edit
                  </button>
                ) : (
                  <>
                    {tab === 'Shape' && layer.model && (
                      <>
                        <Group open={open} setOpen={setOpen} id="model" label={layer.model.name ?? '3D model'}>
                          {modelDefs(layer, comp).map((d) => (
                            <PropRow key={d.path} base="" def={d} layerId={layer.id} ed={ed} />
                          ))}
                        </Group>
                        <p>Turn it with X, Y and Z rotation on the Layer tab; its lights and floor are on the 3D tab.</p>
                      </>
                    )}
                    {tab === 'Shape' && layer.shapes && (
                      <>
                        {outlineOf(layer) && <ShapeCard comp={comp} layer={layer} at={lt(layer)} commit={commit} onGo={seek} open={open} setOpen={setOpen} />}
                        {layer.shapes && (
                          <Group
                            open={open}
                            setOpen={setOpen}
                            id="shapes"
                            label="Parts"
                            tail={<RowTail label="Parts" />}
                            right={
                              <PlainSelect value="" aria-label="Add a part" onChange={(e) => e.target.value && addPart(layer, e.target.value)}>
                                <option value="">+ Add…</option>
                                {Object.keys(PART_ADDS).map((n) => (
                                  <option key={n} value={n}>
                                    {n}
                                  </option>
                                ))}
                              </PlainSelect>
                            }
                          >
                            <ShapeParts layer={layer} ed={ed} />
                            <ShapesEditor
                              layer={layer}
                              onSet={(v) => commit([{ op: 'set', layer: layer.id, path: 'shapes', value: v }])}
                              onError={setNote}
                            />
                          </Group>
                        )}
                      </>
                    )}
                    {tab === 'Text' && layer.text && (
                      <Group open={open} setOpen={setOpen} id="text" label="Text">
                        {TEXT_DEFS.map((d) => (
                          <PropRow key={d.path} base="" def={d} layerId={layer.id} ed={ed} />
                        ))}
                      </Group>
                    )}
                    {tab === 'Text' && (
                      <>
                        {layer.text && (
                          <Group
                            open={open}
                            setOpen={setOpen}
                            id="animators"
                            label="Animators"
                            tail={<RowTail label="Animators" />}
                            right={
                              <PlainSelect
                                value=""
                                onChange={(e) => {
                                  const p = e.target.value;
                                  if (!p) return;
                                  const list = layer.text?.animators ?? [];
                                  commit([
                                    {
                                      op: 'set',
                                      layer: layer.id,
                                      path: `text.animators.${list.length}`,
                                      value: {
                                        name: `Animator ${list.length + 1}`,
                                        props: { [p]: ANIM_PROPS[p].def },
                                        selectors: [{ type: 'range', start: 0, end: 100, offset: 0 }],
                                      },
                                    },
                                  ]);
                                }}
                                className="h-6 rounded bg-violet-600 text-white text-[11px]"
                              >
                                <option value="">+ Animate…</option>
                                {Object.keys(ANIM_PROPS).map((p) => (
                                  <option key={p} value={p}>
                                          {nice(p)}
                                        </option>
                                ))}
                              </PlainSelect>
                            }
                          >
                            {(layer.text.animators ?? []).map((an, ai) => (
                              <Part
                                key={ai}
                                label={an.name ?? `Animator ${ai + 1}`}
                                onDelete={() => commit([{ op: 'set', layer: layer.id, path: `text.animators.${ai}`, value: null }])}
                              >
                                <div className="flex gap-1 pb-1">
                                  <PlainSelect
                                    value=""
                                    onChange={(e) => {
                                      const p = e.target.value;
                                      if (p)
                                        commit([
                                          { op: 'set', layer: layer.id, path: `text.animators.${ai}.props.${p}`, value: ANIM_PROPS[p].def },
                                        ]);
                                    }}
                                    className="h-5 rounded bg-slate-800 text-[10.5px]"
                                  >
                                    <option value="">+ Property</option>
                                    {Object.keys(ANIM_PROPS)
                                      .filter((p) => !(p in an.props))
                                      .map((p) => (
                                        <option key={p} value={p}>
                                          {nice(p)}
                                        </option>
                                      ))}
                                  </PlainSelect>
                                  <PlainSelect
                                    value=""
                                    onChange={(e) => {
                                      const ty = e.target.value;
                                      if (!ty) return;
                                      const sel2 =
                                        ty === 'range'
                                          ? { type: 'range', start: 0, end: 100 }
                                          : ty === 'wiggly'
                                            ? { type: 'wiggly', maxAmount: 100, minAmount: -100, wigglesPerSecond: 2 }
                                            : { type: 'expression', amount: 'textIndex / textTotal * 100' };
                                      commit([
                                        {
                                          op: 'set',
                                          layer: layer.id,
                                          path: `text.animators.${ai}.selectors.${an.selectors.length}`,
                                          value: sel2,
                                        },
                                      ]);
                                    }}
                                    className="h-5 rounded bg-slate-800 text-[10.5px]"
                                  >
                                    <option value="">+ Selector</option>
                                    <option value="range">Range</option>
                                    <option value="wiggly">Wiggly</option>
                                    <option value="expression">Expression</option>
                                  </PlainSelect>
                                </div>
                                {Object.keys(an.props).map((p) => (
                                  <PropRow
                                    key={p}
                                    base={`text.animators.${ai}.props`}
                                    def={{
                                      path: p,
                                      label: nice(p),
                                      kind: ANIM_PROPS[p]?.kind ?? 'num',
                                      def: ANIM_PROPS[p]?.def ?? 0,
                                      animatable: true,
                                    }}
                                    layerId={layer.id}
                                    ed={ed}
                                    onRemove={() => commit([{ op: 'set', layer: layer.id, path: `text.animators.${ai}.props.${p}`, value: null }])}
                                  />
                                ))}
                                {an.selectors.map((s, si) => (
                                  <div key={si} className="ms-sub">
                                    <div className="flex items-center h-6 text-[11px] text-slate-200">
                                      <span className="flex-1">{nice(s.type)} selector</span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          commit([{ op: 'set', layer: layer.id, path: `text.animators.${ai}.selectors.${si}`, value: null }])
                                        }
                                      >
                                        <X className="w-3 h-3 text-slate-500" />
                                      </button>
                                    </div>
                                    {s.type === 'range' &&
                                      SELECTOR_DEFS.map((d) => (
                                        <PropRow
                                          key={d.path}
                                          base={`text.animators.${ai}.selectors.${si}`}
                                          def={d}
                                          layerId={layer.id}
                                          ed={ed}
                                        />
                                      ))}
                                    {s.type === 'wiggly' &&
                                      (
                                        ['maxAmount', 'minAmount', 'wigglesPerSecond', 'correlation', 'temporalPhase', 'spatialPhase'] as const
                                      ).map((k2) => (
                                        <PropRow
                                          key={k2}
                                          base={`text.animators.${ai}.selectors.${si}`}
                                          def={{
                                            path: k2,
                                            label: nice(k2),
                                            kind: 'num',
                                            def: {
                                              maxAmount: 100,
                                              minAmount: -100,
                                              wigglesPerSecond: 2,
                                              correlation: 50,
                                              temporalPhase: 0,
                                              spatialPhase: 0,
                                            }[k2],
                                            animatable: true,
                                          }}
                                          layerId={layer.id}
                                          ed={ed}
                                        />
                                      ))}
                                    {s.type === 'expression' && (
                                      <div className="px-1 pb-1">
                                        <ExprBox
                                          value={s.amount}
                                          onUse={(x) =>
                                            commit([
                                              { op: 'set', layer: layer.id, path: `text.animators.${ai}.selectors.${si}.amount`, value: x },
                                            ])
                                          }
                                          onError={setNote}
                                        />
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </Part>
                            ))}
                          </Group>
                        )}
                      </>
                    )}
                    {tab === 'Layer' && (
                      <>
                        {layer.type !== 'camera' && (
                          <Group open={open} setOpen={setOpen} id="transform" label="Transform">
                            {transformDefs(layer, comp)
                              .filter((d) => d.path.startsWith('transform.'))
                              .map((d) => (
                                <PropRow key={d.path} base="" def={d} layerId={layer.id} ed={ed} />
                              ))}
                          </Group>
                        )}
                        {!layer.threeD && layer.type !== 'camera' && <PathCard layer={layer} commit={commit} open={open} setOpen={setOpen} />}
                        {layer.camera && (
                          <Group open={open} setOpen={setOpen} id="camera" label="Camera">
                            <PropRow
                              base=""
                              def={{
                                path: 'transform.position',
                                label: 'Position',
                                kind: 'vec',
                                def: [comp.w / 2, comp.h / 2, -comp.w * 1.38889],
                                animatable: true,
                              }}
                              layerId={layer.id}
                              ed={ed}
                            />
                            <PropRow
                              base=""
                              def={{
                                path: 'camera.poi',
                                label: 'Point of interest',
                                kind: 'vec',
                                def: [comp.w / 2, comp.h / 2, 0],
                                animatable: true,
                              }}
                              layerId={layer.id}
                              ed={ed}
                            />
                            {['orbit', 'elevation', 'dolly'].map((path) => (
                              <PropRow
                                key={path}
                                base="camera"
                                def={{ path, label: path[0].toUpperCase() + path.slice(1), kind: 'num', def: 0, animatable: true }}
                                layerId={layer.id}
                                ed={ed}
                              />
                            ))}
                            <PropRow
                              base=""
                              def={{ path: 'camera.dof', label: 'Depth of field', kind: 'bool', def: false }}
                              layerId={layer.id}
                              ed={ed}
                            />
                            <PropRow
                              base=""
                              def={{ path: 'camera.focus', label: 'Focus distance', kind: 'num', def: comp.w * 1.38889, animatable: true }}
                              layerId={layer.id}
                              ed={ed}
                            />
                            <PropRow
                              base=""
                              def={{ path: 'camera.aperture', label: 'Aperture', kind: 'num', def: 30, animatable: true }}
                              layerId={layer.id}
                              ed={ed}
                            />
                            <PropRow
                              base=""
                              def={{ path: 'camera.zoom', label: 'Zoom', kind: 'num', def: comp.w * 1.38889, animatable: true }}
                              layerId={layer.id}
                              ed={ed}
                            />
                          </Group>
                        )}
                        {layer.particles && (
                          <Group open={open} setOpen={setOpen} id="particles" label="Particles">
                            {particleDefs.map((d) => (
                              <PropRow key={d.path} base="particles" def={{ ...d, owner: 'particles' }} layerId={layer.id} ed={ed} />
                            ))}
                          </Group>
                        )}
                        {layer.pin && (
                          <Group open={open} setOpen={setOpen} id="pin" label="Corner pin and bend">
                            {(layer.pin.joints?.length ?? 0) < 6 && (
                              <button
                                className="ms-tab"
                                onClick={() =>
                                  commit([
                                    {
                                      op: 'set',
                                      layer: layer.id,
                                      path: 'pin.joints',
                                      value: [...(layer.pin?.joints ?? []), { point: [comp.w / 2, comp.h / 2], offset: [0, 0], radius: 160 }],
                                    },
                                  ])
                                }
                              >
                                + Puppet pin
                              </button>
                            )}
                            {layer.pin.joints?.map((_, n) => (
                              <div key={n} className="border-y border-edge">
                                <button
                                  className="text-xs px-2"
                                  onClick={() => commit([{ op: 'set', layer: layer.id, path: 'pin.joints.' + n, value: null }])}
                                >
                                  Remove pin {n + 1}
                                </button>
                                {(['point', 'offset', 'radius'] as const).map((name) => (
                                  <PropRow
                                    key={name}
                                    base={'pin.joints.' + n}
                                    def={{
                                      path: name,
                                      label: nice(name),
                                      kind: name === 'radius' ? 'num' : 'vec',
                                      def: name === 'radius' ? 160 : [0, 0],
                                      animatable: name === 'offset',
                                    }}
                                    layerId={layer.id}
                                    ed={ed}
                                  />
                                ))}
                              </div>
                            ))}
                            {pinDefs(comp).map((d) => (
                              <PropRow key={d.path} base="pin" def={d} layerId={layer.id} ed={ed} />
                            ))}
                          </Group>
                        )}
                        {layer.solid && (
                          <Group open={open} setOpen={setOpen} id="solid" label="Solid">
                            <PropRow
                              base=""
                              def={{ path: 'solid.color', label: 'Colour', kind: 'color', def: '#808080', animatable: true }}
                              layerId={layer.id}
                              ed={ed}
                            />
                            <PropRow base="" def={{ path: 'solid.w', label: 'Width', kind: 'num', def: comp.w }} layerId={layer.id} ed={ed} />
                            <PropRow base="" def={{ path: 'solid.h', label: 'Height', kind: 'num', def: comp.h }} layerId={layer.id} ed={ed} />
                          </Group>
                        )}
                        {layer.type !== 'camera' && layer.type !== 'null' && (
                          <Group
                            open={open}
                            setOpen={setOpen}
                            id="masks"
                            label="Masks"
                            tail={<RowTail label="Masks" />}
                            right={
                              <span className="flex gap-1">
                                {(['Rect', 'Ellipse'] as const).map((m) => (
                                  <button
                                    key={m}
                                    type="button"
                                    onClick={() => {
                                      const h = layerHandles(comp, layer.id, t);
                                      const xs = h ? h.corners.map((c) => c[0]) : [0, 400];
                                      const ys = h ? h.corners.map((c) => c[1]) : [0, 200];
                                      // In the layer's own space: its box, before any transform.
                                      const size = layer.solid ?? layer.image;
                                      const w = size ? size.w : Math.max(...xs) - Math.min(...xs);
                                      const hh = size ? size.h : Math.max(...ys) - Math.min(...ys);
                                      const cx = size ? size.w / 2 : 0;
                                      const cy = size ? size.h / 2 : layer.text ? -((layer.text.size as number) ?? 100) * 0.35 : 0;
                                      const path = m === 'Rect' ? rectPath(cx, cy, w, hh) : ellipsePath(cx, cy, w, hh);
                                      commit([
                                        { op: 'set', layer: layer.id, path: `masks.${layer.masks?.length ?? 0}`, value: { mode: 'add', path } },
                                      ]);
                                    }}
                                    className="h-6 px-1.5 rounded bg-slate-800 text-[11px]"
                                  >
                                    + {m}
                                  </button>
                                ))}
                              </span>
                            }
                          >
                            {(layer.masks ?? []).map((m, mi) => (
                              <Part
                                key={mi}
                                label={m.name ?? `Mask ${mi + 1}`}
                                name={
                                  <button type="button" className="flex-1 min-w-0 truncate text-left" onClick={() => setMaskIndex(mi === maskIndex ? -1 : mi)}>
                                    {m.name ?? `Mask ${mi + 1}`} · {mi === maskIndex ? 'Done' : 'Edit points'}
                                  </button>
                                }
                                onDelete={() => commit([{ op: 'set', layer: layer.id, path: `masks.${mi}`, value: null }])}
                              >
                                <PropRow
                                  base={`masks.${mi}`}
                                  def={{
                                    path: 'path',
                                    label: 'Mask path',
                                    kind: 'path',
                                    def: { v: [], i: [], o: [], c: true },
                                    animatable: true,
                                  }}
                                  layerId={layer.id}
                                  ed={ed}
                                />
                                {MASK_DEFS.map((d) => (
                                  <PropRow key={d.path} base={`masks.${mi}`} def={d} layerId={layer.id} ed={ed} />
                                ))}
                              </Part>
                            ))}
                          </Group>
                        )}
                        <Group open={open} setOpen={setOpen} id="layer" label="Layer settings">
                          <div className="ms-fields">
                            <span>In / out (s)</span>
                            <span className="flex gap-1">
                              <NumIn v={layer.in ?? 0} onV={(n) => commit([{ op: 'set', layer: layer.id, path: 'in', value: n }])} />
                              <NumIn
                                v={layer.out ?? comp.duration}
                                onV={(n) => commit([{ op: 'set', layer: layer.id, path: 'out', value: n }])}
                              />
                            </span>
                            <span>Start / stretch</span>
                            <span className="flex gap-1">
                              <NumIn v={layer.start ?? 0} onV={(n) => commit([{ op: 'set', layer: layer.id, path: 'start', value: n }])} />
                              <NumIn
                                v={layer.stretch ?? 1}
                                onV={(n) => commit([{ op: 'set', layer: layer.id, path: 'stretch', value: n || 1 }])}
                              />
                            </span>
                            <span>Parent</span>
                            <PlainSelect
                              value={layer.parent ?? ''}
                              onChange={(e) => commit([{ op: 'set', layer: layer.id, path: 'parent', value: e.target.value || null }])}
                              className="h-6 rounded bg-[#0f1013] border border-edge text-[11.5px]"
                            >
                              <option value="">None</option>
                              {comp.layers
                                .filter((x) => x.id !== layer.id)
                                .map((x) => (
                                  <option key={x.id} value={x.id}>
                                    {x.name ?? x.id}
                                  </option>
                                ))}
                            </PlainSelect>
                            <span>Track matte</span>
                            <span className="flex gap-1">
                              <PlainSelect
                                value={layer.matte?.layer ?? ''}
                                onChange={(e) =>
                                  commit([
                                    {
                                      op: 'set',
                                      layer: layer.id,
                                      path: 'matte',
                                      value: e.target.value ? { layer: e.target.value, mode: layer.matte?.mode ?? 'alpha' } : null,
                                    },
                                  ])
                                }
                                className="flex-1 h-6 rounded bg-[#0f1013] border border-edge text-[11.5px]"
                              >
                                <option value="">None</option>
                                {comp.layers
                                  .filter((x) => x.id !== layer.id)
                                  .map((x) => (
                                    <option key={x.id} value={x.id}>
                                      {x.name ?? x.id}
                                    </option>
                                  ))}
                              </PlainSelect>
                              {layer.matte && (
                                <PlainSelect
                                  value={layer.matte.mode}
                                  onChange={(e) => commit([{ op: 'set', layer: layer.id, path: 'matte.mode', value: e.target.value }])}
                                  className="h-6 rounded bg-[#0f1013] border border-edge text-[11.5px]"
                                >
                                  {['alpha', 'alphaInv', 'luma', 'lumaInv'].map((m) => (
                                    <option key={m} value={m}>
                                          {nice(m)}
                                        </option>
                                  ))}
                                </PlainSelect>
                              )}
                            </span>
                            <span>Blend</span>
                            <PlainSelect
                              value={layer.blend ?? 'normal'}
                              onChange={(e) =>
                                commit([
                                  { op: 'set', layer: layer.id, path: 'blend', value: e.target.value === 'normal' ? null : e.target.value },
                                ])
                              }
                              className="h-6 rounded bg-[#0f1013] border border-edge text-[11.5px]"
                            >
                              {BLEND_MODES.map((m) => (
                                <option key={m} value={m}>
                                          {nice(m)}
                                        </option>
                              ))}
                            </PlainSelect>
                            <span>Switches</span>
                            <span className="flex gap-3">
                              {(['motionBlur', 'solo'] as const).map((s) => (
                                <label key={s} className="flex items-center gap-1">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(layer[s])}
                                    onChange={(e) => commit([{ op: 'set', layer: layer.id, path: s, value: e.target.checked || null }])}
                                  />
                                  {s === 'motionBlur' ? 'Motion blur' : 'Solo'}
                                </label>
                              ))}
                            </span>
                          </div>
                        </Group>
                      </>
                    )}
                    {tab === '3D' && (
                      <>
                        {!layer.model && <button
                          type="button"
                          className="ms-wide"
                          aria-pressed={Boolean(layer.threeD)}
                          onClick={() =>
                            commit(
                              layer.threeD
                                ? [{ op: 'set', layer: layer.id, path: 'threeD', value: null }]
                                : [
                                    { op: 'set', layer: layer.id, path: 'threeD', value: true },
                                    { op: 'set', layer: layer.id, path: 'lighting', value: 100 },
                                    ...(layer.surroundings ? [] : [{ op: 'set' as const, layer: layer.id, path: 'surroundings', value: 'studio' }]),
                                  ],
                            )
                          }
                        >
                          <Box />
                          {layer.threeD ? 'Make it flat again' : 'Make it 3D'}
                        </button>}
                        {layer.threeD &&
                          (
                            [
                              ...(layer.model ? [] : [['depth', 'Depth and material', depthRows] as const]),
                              ['light', 'Main light', layer.model ? /^(light|spot)/ : lightRows],
                              ['fill', 'Second light', /^fill/],
                              ['rim', 'Edge light', /^rim/],
                              ['floor', 'Floor', /^floor/],
                            ] as const
                          ).map(([id, label, rows]) => (
                            <Group key={id} open={open} setOpen={setOpen} id={id} label={label}>
                              {transformDefs(layer, comp)
                                .filter((d) => rows.test(d.path))
                                .map((d) => (
                                  <PropRow key={d.path} base="" def={d} layerId={layer.id} ed={ed} />
                                ))}
                            </Group>
                          ))}
                        {layer.threeD && <p>Turn it with X, Y and Z rotation on the Layer tab.</p>}
                      </>
                    )}
                    {tab === 'Effects' && (
                      <>
                        {layer.type !== 'camera' && layer.type !== 'null' && (
                          <Group
                            open={open}
                            setOpen={setOpen}
                            id="effects"
                            label="Effects"
                            tail={<RowTail label="Effects" />}
                            right={
                              <PlainSelect
                                value=""
                                onChange={(e) => {
                                  if (e.target.value) addEffect(e.target.value, [layer]);
                                }}
                                className="h-6 rounded bg-violet-600 text-white text-[11px]"
                              >
                                <option value="">+ Effect…</option>
                                {effectChoices}
                              </PlainSelect>
                            }
                          >
                            {!layer.effects?.length && <p>No effects on this layer yet: click one in the Library, or add one here.</p>}
                                {(layer.effects ?? []).map((ef, ei) => (
                              <Part
                                key={ei}
                                label={effectName(ef)}
                                left={
                                  <InspectorToggle
                                    label={effectName(ef)}
                                    on={ef.enabled !== false}
                                    onChange={(on) => commit([{ op: 'set', layer: layer.id, path: `effects.${ei}.enabled`, value: on ? null : false }])}
                                  />
                                }
                                onDelete={() => commit([{ op: 'set', layer: layer.id, path: `effects.${ei}`, value: null }])}
                              >
                                {ef.made && madeDefs(ef.made).map((def) => <PropRow key={def.path} base={`effects.${ei}.p`} def={def} layerId={layer.id} ed={ed} />)}
                                {Object.entries(EFFECT_PARAMS[ef.type]).map(([pk, pd]) => (
                                  <PropRow
                                    key={pk}
                                    base={`effects.${ei}.p`}
                                    def={{
                                      path: pk,
                                      label: nice(pk),
                                      kind: /color$/i.test(pk) ? 'color' : kindOf(pd),
                                      def: pd,
                                      owner: ef.type,
                                      animatable: typeof pd === 'number' || Array.isArray(pd) || kindOf(pd) === 'color',
                                    }}
                                    layerId={layer.id}
                                    ed={ed}
                                  />
                                ))}
                              </Part>
                            ))}
                          </Group>
                        )}
                      </>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </aside>
      </div>
      <footer className="ms-foot">
        <span className="truncate min-w-0 text-slate-400">{comp.name || title || 'Motion'}</span>
        <button type="button" title="Length and frame rate" onClick={() => { showRight(true); showHist(false); setTab('Motion'); }}>
          {comp.w}×{comp.h} · {comp.fps} fps · {fmt(comp.duration)} s
        </button>
        <span className="flex-1" />
        <span className={snap ? 'text-slate-400' : 'text-slate-600'}>Snap {snap ? 'on' : 'off'}</span>
        <button type="button" aria-expanded={shortcuts} onClick={() => help(!shortcuts)}>
          Shortcuts
        </button>
      </footer>
      {shortcuts && (
        <div className="ms-help" role="group" aria-label="Keyboard shortcuts">
          <div>
            <b>Keyboard shortcuts</b>
            <button type="button" title="Close" aria-label="Close" onClick={() => help(false)}>
              <X />
            </button>
          </div>
          <dl>
            {[
              ['Space', 'Play or pause'],
              ['← →', 'One frame'],
              ['Home End', 'Start, end'],
              ['B', 'Split'],
              ['K', 'Keyframe'],
              ['M', 'Marker'],
              ['F', 'Picture only'],
              ['F9', 'Easy ease'],
              ['Ctrl C, V', 'Copy a key, paste it here'],
              ['Ctrl D', 'Duplicate'],
              ['Del', 'Delete the picked keyframe, or the layer'],
              ['Ctrl Z, Y', 'Undo, redo'],
              ['Ctrl S', 'Save a template'],
              ['Esc', `Back to ${back}`],
            ].map(([keys, what]) => (
              <React.Fragment key={keys}>
                <dt>{keys}</dt>
                <dd>{what}</dd>
              </React.Fragment>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
};

const ExprBox: React.FC<{ value: string; onUse: (x: string) => void; onError: (m: string) => void }> = ({ value, onUse, onError }) => {
  const [txt, setTxt] = useState(value);
  useEffect(() => setTxt(value), [value]);
  return (
    <div className="flex gap-1">
      <textarea
        value={txt}
        onChange={(e) => setTxt(e.target.value)}
        rows={3}
        className="flex-1 rounded bg-[#0b0c0f] border border-edge p-1 font-mono text-[11px] text-emerald-200"
      />
      <button
        type="button"
        onClick={() => {
          const err = checkExpression(txt);
          if (err) onError(`Expression: ${err}`);
          else onUse(txt);
        }}
        className="self-start px-2 py-0.5 rounded bg-emerald-600 text-white text-[11px]"
      >
        Use
      </button>
    </div>
  );
};

const PART_ADDS: Record<string, unknown> = {
  Fill: { ty: 'fill', color: '#ffffff' },
  Stroke: { ty: 'stroke', color: '#ffffff', width: 4 },
  'Gradient fill': { ty: 'gfill', kind: 'linear', start: [-200, 0], end: [200, 0], stops: [[0, '#ffb35c'], [1, '#e5484d']] },
  'Trim (draws itself)': { ty: 'trim', start: 0, end: { k: [{ t: 0, v: 0, e: EASES.easeInOut }, { t: 1, v: 100 }] } },
  Repeater: { ty: 'repeater', copies: 5, transform: { position: [80, 0] } },
  'Round corners': { ty: 'round', radius: 20 },
  'Zig zag': { ty: 'zigzag', size: 10, ridges: 6 },
  Wiggle: { ty: 'wiggle', size: 8, detail: 4, speed: 2 },
  Twist: { ty: 'twist', angle: 90 },
  'Pucker and bloat': { ty: 'pucker', amount: 30 },
};
const num = (path: string, label: string, def: number, range?: [number, number, number]): PropDef => ({ path, label, kind: 'num', def, animatable: true, ...(range ? { range } : {}) });
const pair = (path: string, label: string, def: number[]): PropDef => ({ path, label, kind: 'vec', def, animatable: true });
const seen = num('opacity', 'Opacity', 100, [0, 100, 1]);
const ends = [{ path: 'cap', label: 'Ends', kind: 'select' as Kind, def: 'round', options: ['butt', 'round', 'square'] }, { path: 'join', label: 'Corners', kind: 'select' as Kind, def: 'round', options: ['miter', 'round', 'bevel'] }];
/** The settings each part of a shape has, as rows. */
const PART_ROWS: Record<string, PropDef[]> = {
  rect: [pair('size', 'Size', [100, 100]), pair('position', 'Position', [0, 0]), num('roundness', 'Roundness', 0, [0, 200, 1])],
  ellipse: [pair('size', 'Size', [100, 100]), pair('position', 'Position', [0, 0])],
  star: [num('points', 'Points', 5, [3, 24, 1]), num('outerRadius', 'Outer radius', 50, [1, 600, 1]), num('innerRadius', 'Inner radius', 25, [1, 600, 1]), num('rotation', 'Rotation', 0, [-180, 180, 1]), num('outerRoundness', 'Tip roundness', 0, [0, 200, 1]), num('innerRoundness', 'Dip roundness', 0, [0, 200, 1])],
  path: [],
  fill: [{ path: 'color', label: 'Colour', kind: 'color', def: '#ffffff', animatable: true }, seen],
  stroke: [{ path: 'color', label: 'Colour', kind: 'color', def: '#ffffff', animatable: true }, num('width', 'Width', 2, [0, 80, 0.5]), seen, ...ends],
  gfill: [{ path: 'kind', label: 'Kind', kind: 'select', def: 'linear', options: ['linear', 'radial'] }, pair('start', 'From', [0, 0]), pair('end', 'To', [100, 0]), seen],
  gstroke: [{ path: 'kind', label: 'Kind', kind: 'select', def: 'linear', options: ['linear', 'radial'] }, pair('start', 'From', [0, 0]), pair('end', 'To', [100, 0]), num('width', 'Width', 2, [0, 80, 0.5]), seen, ...ends],
  trim: [num('start', 'Start', 0, [0, 100, 1]), num('end', 'End', 100, [0, 100, 1]), num('offset', 'Offset', 0, [-360, 360, 1])],
  repeater: [num('copies', 'Copies', 3, [0, 40, 1]), num('offset', 'Offset', 0, [-20, 20, 0.1]), pair('transform.position', 'Step', [100, 0]), pair('transform.scale', 'Scale', [100, 100]), num('transform.rotation', 'Rotation', 0, [-180, 180, 1]), num('transform.startOpacity', 'First opacity', 100, [0, 100, 1]), num('transform.endOpacity', 'Last opacity', 100, [0, 100, 1])],
  round: [num('radius', 'Radius', 0, [0, 200, 1])],
  offset: [num('amount', 'Amount', 0, [-100, 100, 1])],
  merge: [{ path: 'mode', label: 'Mode', kind: 'select', def: 'add', options: ['add', 'subtract', 'intersect', 'exclude'] }],
  zigzag: [num('size', 'Size', 10, [0, 100, 1]), num('ridges', 'Ridges', 5, [0, 40, 1]), { path: 'smooth', label: 'Smooth', kind: 'bool', def: false }],
  pucker: [num('amount', 'Amount', 0, [-100, 100, 1])],
  wiggle: [num('size', 'Size', 10, [0, 100, 1]), num('detail', 'Detail', 3, [1, 20, 1]), num('speed', 'Speed', 2, [0, 20, 0.1])],
  twist: [num('angle', 'Angle', 0, [-720, 720, 1])],
};
const MOST_PARTS = 24;
/** A shape layer's parts, each with its settings: the shape itself, its colours, and what bends it. */
const ShapeParts: React.FC<{ layer: Layer; ed: Ed }> = ({ layer, ed }) => {
  const parts: { path: string; item: ShapeItem }[] = [];
  const walk = (items: ShapeItem[], base: string) => items.forEach((item, n) => (item.ty === 'group' ? walk(item.items ?? [], `${base}.${n}.items`) : parts.push({ path: `${base}.${n}`, item })));
  walk(layer.shapes ?? [], 'shapes');
  const outlines = parts.filter((p) => p.item.ty === 'path').length;
  const shown = parts.filter((p) => p.item.ty !== 'path').slice(0, MOST_PARTS);
  return (
    <>
      {shown.map(({ path, item }) => (
        <Part key={path} label={PART_NAMES[item.ty] ?? nice(item.ty)} onDelete={() => ed.commit([{ op: 'set', layer: layer.id, path, value: null }])}>
          {(PART_ROWS[item.ty] ?? []).map((d) => (
            <PropRow key={d.path} base={path} def={d} layerId={layer.id} ed={ed} />
          ))}
          {(item.ty === 'gfill' || item.ty === 'gstroke') && Array.isArray(item.stops) && (
            <div className="ms-prop">
              <div>
                <span className="ms-prop-name">Colours</span>
                <span className="ms-value">
                  {item.stops.map(([, c], n) => (
                    <input key={n} type="color" aria-label={`Colour ${n + 1}`} value={c.slice(0, 7)} onChange={(e) => ed.commit([{ op: 'set', layer: layer.id, path: `${path}.stops.${n}.1`, value: e.target.value + c.slice(7) }])} />
                  ))}
                </span>
                <RowTail label="Colours" />
              </div>
            </div>
          )}
        </Part>
      ))}
      {parts.length - outlines > shown.length && <p>{parts.length - outlines - shown.length} more parts: they are in the code below.</p>}
    </>
  );
};

/** The whole list as code, for what the rows do not have; put away until asked for. */
const ShapesEditor: React.FC<{ layer: Layer; onSet: (v: unknown) => void; onError: (m: string) => void }> = ({ layer, onSet, onError }) => {
  const [open, setOpen] = useState(false);
  const [txt, setTxt] = useState('');
  useEffect(() => {
    if (open) setTxt(JSON.stringify(layer.shapes, (_, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v), 1));
  }, [open, layer.shapes]);
  return (
    <div className="ms-code">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <ChevronDown /> : <ChevronRight />}
        As code
      </button>
      {open && (
        <>
          <textarea value={txt} onChange={(e) => setTxt(e.target.value)} rows={10} spellCheck={false} aria-label="The parts as code" />
          <button
            type="button"
            className="ms-tab ms-small"
            onClick={() => {
              try {
                onSet(JSON.parse(txt));
              } catch (e) {
                onError(`The code does not read: ${e instanceof Error ? e.message : String(e)}`);
              }
            }}
          >
            Use this code
          </button>
        </>
      )}
    </div>
  );
};

export default CompEditor;

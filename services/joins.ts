/**
 * Transitions drawn from both pictures: the one before the cut and the one
 * after it, by a few lines of GLSL (services/comp/made.ts). Eight come with
 * Dhvani; AI apps make others (dhvani_app_effects). Where the video has no
 * frames past its cut the other side is held still, so any cut can have one:
 * coming up to the cut the picture before plays and the first one after waits;
 * past it the last one before waits and the picture after plays.
 *
 * One drawing for the preview (components/VideoEffects.tsx) and the MP4
 * (services/videoEffectPass.ts, server/lib/pageEffects.js).
 */
import type { AnyCanvas, Ctx2D } from './comp/canvas.ts';
import { drawTransition } from './comp/effects.ts';
import { cleanTransition, type MadeEffect } from './comp/made.ts';
import type { Effect } from './comp/model.ts';
import { smoothShare, smoothSides } from '../server/lib/smoothCut.js';
import type { CutFx } from './cutFx.ts';
import { v1FxAt, v1SourceTime, type V1Fx } from './v1Fx.ts';
import type { ClipTransform } from './videoEdit.ts';

/** How long a new one is: two pictures want a little longer to be seen passing. */
export const JOIN_SECONDS = 0.8;
/** One on a cut: the transition whole, and what is set on it. */
export interface Join {
  made: MadeEffect;
  p?: Effect['p'];
}
/** Saved ones made safe; undefined for what may not run. */
export const cleanJoin = (raw: unknown): Join | undefined => {
  const made = cleanTransition((raw as Join | undefined)?.made);
  if (!made) return undefined;
  const given = (raw as Join).p;
  const p = given && typeof given === 'object' ? Object.fromEntries(Object.entries(given).filter(([k, v]) => Object.hasOwn(made.settings, k) && ['number', 'string', 'boolean', 'object'].includes(typeof v) && v !== null)) : {};
  return { made, ...(Object.keys(p).length ? { p: p as Effect['p'] } : {}) };
};

const ready = (id: string, name: string, about: string, code: string, settings: MadeEffect['settings'] = {}): MadeEffect => ({ id: `ready-${id}`, name, about, code: code.trim(), settings });
const EASE = 'float ease(float t) { return t * t * (3.0 - 2.0 * t); }';
/** Those that come with Dhvani. */
export const READY_JOINS: MadeEffect[] = [
  ready('cube', 'Cube', 'The two pictures are sides of a cube that turns', `
vec4 side(vec2 uv, float turn, bool after) {
  float a = turn * 1.5707963;
  float x = (uv.x - 0.5) * size.x / size.y, y = uv.y - 0.5, half_w = 0.5 * size.x / size.y;
  float eye = 2.2, z0 = half_w;
  vec3 ray = vec3(x, y, eye);
  vec3 n = vec3(sin(a), 0.0, -cos(a)), across = vec3(cos(a), 0.0, sin(a));
  vec3 middle = vec3(0.0, 0.0, eye + z0) + n * z0;
  float d = dot(ray, n);
  if (d > -0.001) return vec4(0.0);
  vec3 hit = ray * (dot(middle, n) / d) - middle;
  vec2 at = vec2(dot(hit, across) / (2.0 * half_w) + 0.5, hit.y + 0.5);
  vec4 c = after ? to(at) : from(at);
  return vec4(c.rgb * (1.0 - shade * abs(sin(a))), c.a);
}
${EASE}
vec4 transition(vec2 uv) {
  float t = ease(progress);
  float way = backwards ? -1.0 : 1.0;
  vec4 a = side(uv, -t * way, false), b = side(uv, (1.0 - t) * way, true);
  vec4 c = a.a > b.a ? a : b;
  return c.a > 0.0 ? c : vec4(0.0, 0.0, 0.0, 1.0);
}`, { shade: { kind: 'number', label: 'Shade', def: 0.55, min: 0, max: 1 }, backwards: { kind: 'switch', label: 'The other way', def: false } }),
  ready('ripple', 'Ripple', 'A wave runs out from a point and leaves the next picture behind it', `
${EASE}
vec4 transition(vec2 uv) {
  vec2 shape = vec2(size.x / size.y, 1.0);
  vec2 way = (uv - centre) * shape;
  float d = length(way), far = length(shape) * 1.05;
  float front = ease(progress) * (far + 0.35) - 0.15;
  float near = exp(-pow((d - front) * 7.0, 2.0));
  vec2 bend = (d > 0.0001 ? way / d : vec2(0.0)) * sin((d - front) * waves * 6.2831853) * near * strength * 0.06 / shape;
  float seen = smoothstep(front + 0.03, front - 0.03, d);
  vec4 c = mix(fromEdge(uv + bend), toEdge(uv + bend), seen);
  return vec4(c.rgb + near * light * 0.35 * c.a, c.a);
}`, { centre: { kind: 'point', label: 'From', def: [0.5, 0.5] }, strength: { kind: 'number', label: 'Strength', def: 1, min: 0, max: 3 }, waves: { kind: 'number', label: 'Waves', def: 6, min: 1, max: 20 }, light: { kind: 'number', label: 'Light', def: 0.4, min: 0, max: 1 } }),
  ready('swirl', 'Swirl', 'The picture winds up round its middle and unwinds as the next', `
vec4 transition(vec2 uv) {
  vec2 shape = vec2(size.x / size.y, 1.0);
  vec2 way = (uv - 0.5) * shape;
  float peak = 1.0 - abs(progress * 2.0 - 1.0);
  float d = length(way);
  float a = turns * 6.2831853 * peak * peak * exp(-d * 2.2);
  vec2 at = (spin(progress < 0.5 ? a : -a) * way) / shape * (1.0 - 0.25 * peak) + 0.5;
  return mix(fromEdge(at), toEdge(at), smoothstep(0.42, 0.58, progress));
}`, { turns: { kind: 'number', label: 'Turns', def: 1, min: 0.2, max: 4 } }),
  ready('blocks', 'Blocks', 'The picture falls apart into blocks that turn into the next one', `
vec4 transition(vec2 uv) {
  vec2 cells = vec2(floor(across + 0.5), max(1.0, floor(across * size.y / size.x + 0.5)));
  vec2 cell = floor(uv * cells);
  float when = mix((cell.x + cell.y) / (cells.x + cells.y), rand(cell + 3.0), mixed);
  float t = clamp((progress * 1.5 - when * 0.5) * 1.0, 0.0, 1.0);
  t = t * t * (3.0 - 2.0 * t);
  vec2 inside = fract(uv * cells) - 0.5;
  float squash = max(abs(cos(t * 3.1415927)), 0.001);
  if (abs(inside.x) > 0.5 * squash) return vec4(back.rgb, 1.0);
  vec2 at = (cell + vec2(inside.x / squash, inside.y) + 0.5) / cells;
  vec4 c = t < 0.5 ? from(at) : to(at);
  return vec4(c.rgb * (0.45 + 0.55 * squash), c.a);
}`, { across: { kind: 'number', label: 'Blocks across', def: 12, min: 2, max: 40 }, mixed: { kind: 'number', label: 'Out of order', def: 0.35, min: 0, max: 1 }, back: { kind: 'color', label: 'Behind them', def: '#000000' } }),
  ready('burn', 'Burn', 'The picture burns away from the edge in, as paper does', `
vec4 transition(vec2 uv) {
  vec2 p = uv * vec2(size.x / size.y, 1.0);
  float edge = fbm(p * 3.2 * detail + 4.0) * 0.72 + length(uv - 0.5) * -0.45 + 0.42;
  float at = progress * 1.35 - 0.18;
  float gone = smoothstep(edge - 0.015, edge + 0.015, at);
  float glow = smoothstep(0.13, 0.0, abs(edge - at));
  float black = smoothstep(edge - 0.16, edge - 0.02, at) * (1.0 - gone);
  vec4 c = mix(from(uv), to(uv), gone);
  c.rgb = mix(c.rgb, vec3(0.05, 0.02, 0.01), black * 0.85);
  c.rgb += flame.rgb * pow(glow, 3.0) * 1.6 + vec3(1.0, 0.85, 0.5) * pow(glow, 12.0);
  return vec4(c.rgb, max(c.a, glow));
}`, { flame: { kind: 'color', label: 'Flame', def: '#ff6a1a' }, detail: { kind: 'number', label: 'Detail', def: 1, min: 0.3, max: 4 } }),
  ready('ink', 'Ink', 'The next picture spreads like ink in water', `
vec4 transition(vec2 uv) {
  vec2 p = (uv - centre) * vec2(size.x / size.y, 1.0);
  float cloud = fbm(vec3(p * 2.6 * detail, time * 0.5)) + 0.5 * fbm(p * 7.0 * detail + 9.0);
  float d = length(p) * 0.85 - (cloud - 0.75) * 1.1;
  float at = progress * 2.1 - 0.75;
  float seen = smoothstep(at + soft * 0.3 + 0.01, at - 0.01, d);
  return mix(from(uv), to(uv), seen * smoothstep(0.0, 0.06, progress) + (1.0 - smoothstep(0.0, 0.06, 1.0 - progress)) * (1.0 - seen));
}`, { centre: { kind: 'point', label: 'From', def: [0.5, 0.5] }, soft: { kind: 'number', label: 'Softness', def: 0.35, min: 0, max: 1 }, detail: { kind: 'number', label: 'Detail', def: 1, min: 0.3, max: 3 } }),
  ready('glass', 'Broken glass', 'The picture cracks and its pieces fall from the next one', `
vec2 corner(vec2 cell) { return cell + 0.5 + 0.42 * (vec2(rand(cell), rand(cell + 17.0)) * 2.0 - 1.0); }
vec4 transition(vec2 uv) {
  vec2 shape = vec2(size.x / size.y, 1.0);
  vec4 c = to(uv);
  float crack = smoothstep(0.0, 0.12, progress);
  for (int k = 0; k < 3; k++) {
    float fall = max(0.0, progress - 0.1 - float(k) * 0.12) / (0.9 - float(k) * 0.12);
    vec2 at = uv - vec2((float(k) - 1.0) * 0.05 * fall, fall * fall * (1.15 + 0.2 * float(k)));
    vec2 q = at * shape * pieces;
    float one = 9.0, two = 9.0;
    vec2 mine = vec2(0.0);
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 cell = floor(q) + vec2(float(x), float(y));
        float d = distance(q, corner(cell));
        if (d < one) { two = one; one = d; mine = cell; } else if (d < two) { two = d; }
      }
    }
    if (int(floor(rand(mine + 5.0) * 2.999)) != k) continue;
    vec4 piece = from(at);
    float line = smoothstep(0.05, 0.0, two - one) * crack;
    piece.rgb = mix(piece.rgb, vec3(1.0), line * 0.6) * (1.0 + 0.12 * crack * (rand(mine) - 0.5));
    if (piece.a > 0.0) c = piece;
  }
  return c;
}`, { pieces: { kind: 'number', label: 'Pieces', def: 5, min: 2, max: 12 } }),
  ready('stretch', 'Stretch push', 'One picture pushes the other off, both pulled long by the speed', `
vec4 transition(vec2 uv) {
  float t = progress < 0.5 ? 4.0 * progress * progress * progress : 1.0 - pow(-2.0 * progress + 2.0, 3.0) / 2.0;
  float fast = 1.0 - abs(progress * 2.0 - 1.0);
  vec2 along = down ? vec2(0.0, 1.0) : vec2(1.0, 0.0);
  float bulge = strength * 0.18 * fast * sin(dot(uv, along.yx) * 3.1415927);
  float x = dot(uv, along) + t + bulge * (1.0 - fast);
  vec4 sum = vec4(0.0);
  for (int k = 0; k < 10; k++) {
    float at = x + (float(k) - 4.5) * 0.013 * fast * strength;
    vec2 other = uv * along.yx;
    vec4 c = at < 1.0 ? fromEdge(other + along * at) : toEdge(other + along * (at - 1.0));
    sum += vec4(c.rgb * c.a, c.a);
  }
  return sum.a > 0.0 ? vec4(sum.rgb / sum.a, sum.a / 10.0) : vec4(0.0);
}`, { strength: { kind: 'number', label: 'Strength', def: 1, min: 0, max: 3 }, down: { kind: 'switch', label: 'Up, not sideways', def: false } }),
];

type Pic = { canvas: AnyCanvas; ctx: Ctx2D };
/** One moment of a transition: how far it is, and whether the picture that plays is the one after the cut. */
export interface JoinMoment {
  progress: number;
  after: boolean;
  /** Seconds since it began. */
  time: number;
}
/** Draws `join` on `pic`, which holds the picture that plays; `held` is the other one. False where it could not be drawn. */
export const drawJoin = (pic: Pic, held: CanvasImageSource, join: Join, moment: JoinMoment, errors?: Set<string>) => drawTransition(pic, held as AnyCanvas, join.made, join.p, moment, errors);

/* ---------- on V1's cuts ---------- */

/** One side of a transition on V1: when it is on (the timeline's clock), what plays there, and what waits. */
export interface V1JoinSpan {
  start: number;
  end: number;
  join: Join;
  after: boolean;
  /** How far it is at `t`. */
  at: (t: number) => JoinMoment;
  /** The held picture: its moment on V1 (after speed ramps), and the effects that are on it there, with their clock. */
  held: { t: number; effects: Effect[]; from: number };
  /** The stretch of V1's own effects it lies on, or none: they are drawn first. */
  fx?: V1Fx;
}
/** A frame's length, near enough: the held picture is the last one before the cut, not the first after it. */
const FRAME = 1 / 30;
const heldAt = (fx: V1Fx[] | undefined, t: number) => {
  const e = v1FxAt(fx, t);
  const effects = e?.effects?.filter((x) => x.enabled !== false) ?? [];
  return { t: v1SourceTime(fx, t).t, effects, from: e ? (e.effectsFrom ?? 0) + t - e.start : 0 };
};
/** Every side of every such transition on V1, cut where V1's own effects change so each part has one set of them. */
export const v1Joins = (cutFx: CutFx[], removed: readonly { start: number; end: number }[], fx?: V1Fx[]): V1JoinSpan[] =>
  cutFx.flatMap((c) => {
    if (c.kind !== 'made' || !c.join) return [];
    const join = c.join;
    const side = smoothSides(c.at, c.seconds, [...removed]);
    const span = side.half * 2;
    const at = (after: boolean) => (t: number): JoinMoment => {
      const progress = Math.min(1, Math.max(0, smoothShare(side, t) ?? (after ? 1 : 0)));
      return { progress, after, time: progress * span };
    };
    const parts = [
      { from: side.from, to: side.left, after: false, held: side.right + FRAME / 2 },
      { from: side.right, to: side.to, after: true, held: Math.max(0, side.left - FRAME / 2) },
    ];
    return parts.flatMap(({ from, to, after, held }) => {
      const edges = [...new Set([from, to, ...(fx ?? []).flatMap((e) => [e.start, e.end]).filter((t) => t > from + 1e-3 && t < to - 1e-3)])].sort((a, b) => a - b);
      return edges.slice(1).flatMap((end, n): V1JoinSpan[] => {
        const start = edges[n];
        if (end - start < 1e-3) return [];
        return [{ start, end, join, after, at: at(after), held: heldAt(fx, held), fx: v1FxAt(fx, (start + end) / 2) ?? undefined }];
      });
    });
  });

/* ---------- on the cut between two clips ---------- */

/** Where a clip's picture lies in a frame, as a canvas' transform from the picture's own px to a frame `w` × `h`. */
const placed = (size: { width: number; height: number }, tr: Pick<ClipTransform, 'zoom' | 'x' | 'y' | 'rotation'>, w: number, h: number): DOMMatrix => {
  const fit = Math.min(w / size.width, h / size.height) * tr.zoom;
  return new DOMMatrix().translate(w / 2 + tr.x * w, h / 2 + tr.y * h).rotate(tr.rotation).scale(fit).translate(-size.width / 2, -size.height / 2);
};
/**
 * The picture before as it lies under the one after: drawn into `onto`, which
 * has the shape of the picture after, so the two meet as they do on screen.
 */
export const layUnder = (onto: Pic, picture: CanvasImageSource, before: { size: { width: number; height: number }; transform: ClipTransform }, after: { size: { width: number; height: number }; transform: ClipTransform }, frame: { width: number; height: number }) => {
  const { width, height } = onto.canvas;
  const m = new DOMMatrix().scale(width / after.size.width, height / after.size.height).multiply(placed(after.size, after.transform, frame.width, frame.height).inverse()).multiply(placed(before.size, before.transform, frame.width, frame.height));
  onto.ctx.setTransform(1, 0, 0, 1, 0, 0);
  onto.ctx.clearRect(0, 0, width, height);
  onto.ctx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
  onto.ctx.drawImage(picture, 0, 0, before.size.width, before.size.height);
  onto.ctx.setTransform(1, 0, 0, 1, 0, 0);
};

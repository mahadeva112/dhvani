import { EFFECT_PARAMS } from './effects.ts';
import { checkMade, cleanMade } from './made.ts';
import { BLEND_MODES, EFFECT_TYPES, LAYER_TYPES, MOVES_TO, MOVES_WHAT, SURFACES, SURROUNDINGS } from './model.ts';
import { pathTrouble } from './shapeLibrary.ts';
import { easeOf } from './value.ts';

/*
 * What the engine does not know in a comp someone else wrote (an AI app): it
 * is left out without a word when the comp is read, so it is named here.
 */

/** What an emitter's particles look like. */
export const PARTICLE_SHAPES = ['confetti', 'circle', 'fire', 'smoke', 'water', 'sparks'] as const;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const oneOf = (list: readonly string[], v: unknown) => v === undefined || v === null || (typeof v === 'string' && list.includes(v));

const inEffects = (effects: unknown, on: string): string[] =>
  (Array.isArray(effects) ? effects : []).flatMap((e) => {
    if (isObj(e) && e.type === 'custom') {
      const made = cleanMade(e.made);
      if (!made) return [`${on}: the made effect was left out: ${e.made === undefined ? 'give effect, its name' : checkMade(e.made)}`];
      return Object.keys(isObj(e.p) ? e.p : {})
        .filter((k) => !Object.hasOwn(made.settings, k))
        .map((k) => `${on}: ${made.name} has no setting "${k}" (it has: ${Object.keys(made.settings).join(', ') || 'none'})`);
    }
    const type = isObj(e) ? String(e.type) : String(e);
    if (!Object.hasOwn(EFFECT_PARAMS, type)) return [`${on}: there is no effect "${type}" (there are: ${EFFECT_TYPES.join(', ')}, and the made ones: dhvani_app_effects)`];
    const known = EFFECT_PARAMS[type as keyof typeof EFFECT_PARAMS];
    return Object.keys(isObj(e) && isObj(e.p) ? e.p : {})
      .filter((k) => !Object.hasOwn(known, k))
      .map((k) => `${on}: ${type} has no setting "${k}" (it has: ${Object.keys(known).join(', ')})`);
  });

/** Paths by a name nobody knows and eases that are none, anywhere in a layer. */
const inPaths = (o: unknown, on: string): string[] => {
  if (Array.isArray(o)) return o.flatMap((x) => inPaths(x, on));
  if (!isObj(o)) return [];
  const own = Array.isArray(o.k) ? o.k.flatMap((k) => (isObj(k) && k.e !== undefined && k.t !== undefined && !easeOf(k.e) ? [`${on}: there is no ease ${JSON.stringify(k.e).slice(0, 40)}`] : [])) : [];
  const paths = 'path' in o ? (isObj(o.path) && Array.isArray(o.path.k) ? o.path.k.map((k) => (isObj(k) ? k.v : null)) : [o.path]).flatMap((v) => { const bad = pathTrouble(v); return bad ? [`${on}: ${bad}`] : []; }) : [];
  return [...own, ...paths, ...Object.entries(o).flatMap(([k, v]) => (k === 'image' || k === 'model' || k === 'made' ? [] : inPaths(v, on)))];
};

const inLayer = (l: unknown, n: number): string[] => {
  if (!isObj(l)) return [`Layer ${n + 1} is not a layer`];
  const on = `Layer "${String(l.name ?? l.id ?? n + 1)}"`;
  if (!(LAYER_TYPES as string[]).includes(String(l.type))) return [`${on} was left out: there is no layer type "${String(l.type)}" (there are: ${LAYER_TYPES.join(', ')})`];
  return [
    ...(l.type === 'image' && !(isObj(l.image) && ((typeof l.image.src === 'string' && l.image.src) || l.image.clip)) ? [`${on} shows nothing: it has no picture (image: {file: absolute path})`] : []),
    ...(l.type === 'model' && !(isObj(l.model) && (typeof l.model.src === 'string' || typeof l.model.file === 'string') && (l.model.src || l.model.file)) ? [`${on} shows nothing: it has no 3D model (model: {file: absolute path of a .glb})`] : []),
    ...(isObj(l.model) && !oneOf(SURROUNDINGS, l.model.surroundings) ? [`${on}: there are no surroundings "${String(l.model.surroundings)}" (there are: ${SURROUNDINGS.join(', ')})`] : []),
    ...(oneOf(SURROUNDINGS, l.surroundings) ? [] : [`${on}: there are no surroundings "${String(l.surroundings)}" (there are: ${SURROUNDINGS.join(', ')})`]),
    ...(isObj(l.model) && typeof l.model.animation === 'string' && l.model.animation !== 'none' && Array.isArray(l.model.animations) && !l.model.animations.some((a) => isObj(a) && isObj(l.model) && a.name === l.model.animation) ? [`${on}: the model has no animation "${l.model.animation}" (it has: ${l.model.animations.map((a) => (isObj(a) ? a.name : '')).join(', ') || 'none'})`] : []),
    ...inEffects(l.effects, on),
    ...inPaths(l, on),
    ...(isObj(l.moves) && !(oneOf(MOVES_TO, l.moves.to ?? '') && oneOf(MOVES_WHAT, l.moves.what)) ? [`${on}: moves is {to: ${MOVES_TO.join(' | ')}, what: ${MOVES_WHAT.join(' | ')}, amount: 0-100}`] : []),
    ...(isObj(l.cue) && !(typeof l.cue.text === 'string' || typeof l.cue.word === 'string') ? [`${on}: cue needs text, the word it comes in on`] : []),
    ...(oneOf(BLEND_MODES, l.blend) ? [] : [`${on}: there is no blend "${String(l.blend)}" (there are: ${BLEND_MODES.join(', ')})`]),
    ...(oneOf(SURFACES, l.surface) ? [] : [`${on}: there is no surface "${String(l.surface)}" (there are: ${SURFACES.join(', ')})`]),
    ...(!isObj(l.particles) || oneOf(PARTICLE_SHAPES, l.particles.shape) ? [] : [`${on}: there is no particle shape "${String(l.particles.shape)}" (there are: ${PARTICLE_SHAPES.join(', ')})`]),
  ];
};

/** What of `raw` (a comp as it was given) will not be drawn, in words; empty when all of it will. */
export const unreadIn = (raw: unknown): string[] => {
  if (!isObj(raw) || !Array.isArray(raw.layers)) return [];
  const own = raw.layers.flatMap(inLayer);
  const inside = isObj(raw.assets) ? Object.entries(raw.assets).flatMap(([id, a]) => unreadIn(a).map((s) => `In ${id}: ${s}`)) : [];
  return [...new Set([...own, ...inside])].slice(0, 30);
};

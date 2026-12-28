/**
 * Effects made in Dhvani by an AI app: a name, settings, and a few lines of
 * GLSL that say each pixel's colour. The graphics card runs them, where there
 * is no file, network or project to reach; what is left to guard against is
 * code that never ends or takes too long, so `checkMade` reads the code first
 * and adds up what one pixel costs.
 *
 * An effect on a layer carries all of itself (Effect.made), so a project looks
 * the same on another computer, and stays as it is when the kept one changes.
 */

export type MadeKind = 'number' | 'color' | 'point' | 'switch';
export interface MadeSetting {
  kind: MadeKind;
  label?: string;
  /** What it starts at: a number, "#rrggbb" or "#rrggbbaa", [x, y] in shares of the picture (0-1), or true / false. */
  def: number | string | number[] | boolean;
  /** Of a number: its slider. */
  min?: number;
  max?: number;
}
export interface MadeEffect {
  id: string;
  name: string;
  /** What it does, in one line. */
  about?: string;
  code: string;
  settings: Record<string, MadeSetting>;
}

export const MAX_CODE = 6000;
export const MAX_SETTINGS = 12;
/** Most work for one pixel: about this many looks at the picture. */
export const MAX_COST = 600;
const MAX_TURNS = 256;

const KINDS: MadeKind[] = ['number', 'color', 'point', 'switch'];

/** What the code may call besides GLSL's own, and what one call costs. */
const MATHS: Record<string, number> = { noise: 1, fbm: 5, rand: 0.1, hsv: 0.1, luma: 0.1, spin: 0.1 };
/** An effect draws on one picture; a transition on two, the one before and the one after, `progress` of the way. */
interface Sort {
  entry: 'effect' | 'transition';
  helpers: Record<string, number>;
  given: string[];
  look: string;
}
const sort = (entry: Sort['entry'], pictures: string[], look: string, more: string[] = []): Sort => {
  const helpers = { ...Object.fromEntries(pictures.map((p) => [p, 1])), ...MATHS };
  return { entry, helpers, given: ['time', 'size', ...more, ...Object.keys(helpers), entry], look };
};
const EFFECT = sort('effect', ['pic', 'picEdge'], 'look at the picture with pic(uv)');
const TRANSITION = sort('transition', ['from', 'fromEdge', 'to', 'toEdge'], 'look at the pictures with from(uv) and to(uv)', ['progress']);
/** Whether code is a transition's: they are kept in one list with the effects. */
export const isTransitionCode = (code: unknown): code is string => typeof code === 'string' && /\bvec4\s+transition\s*\(/.test(withoutComments(code));
const sortOf = (code: unknown): Sort => (isTransitionCode(code) ? TRANSITION : EFFECT);
/** Words that reach past the picture given, or make work that cannot be added up beforehand. */
const REFUSED: Record<string, string> = {
  while: 'write a for loop with fixed ends instead of while', do: 'write a for loop with fixed ends instead of do',
  uniform: 'settings are declared by themselves: list them in settings', varying: 'only the uv given can be used', attribute: 'only the uv given can be used',
  layout: 'it is not needed', precision: 'it is set already', discard: 'return vec4(0.0) instead', main: 'write the function asked for; main is there already',
  inout: 'return the value instead', out: 'return the value instead',
};
const WORDS = new Set(
  ('if else for return break continue switch case default struct const in void bool int uint float true false vec2 vec3 vec4 ivec2 ivec3 ivec4 uvec2 uvec3 uvec4 bvec2 bvec3 bvec4 mat2 mat3 mat4 ' +
    'mat2x2 mat2x3 mat2x4 mat3x2 mat3x3 mat3x4 mat4x2 mat4x3 mat4x4 highp mediump lowp radians degrees sin cos tan asin acos atan sinh cosh tanh pow exp log exp2 log2 sqrt inversesqrt abs sign floor trunc round ceil fract mod ' +
    'min max clamp mix step smoothstep isnan isinf length distance dot cross normalize reflect refract transpose determinant inverse any all not equal lessThan greaterThan dFdx dFdy fwidth uv').split(' ')
);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isColor = (v: unknown): v is string => typeof v === 'string' && /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(v);

/** Comments out, every line where it was, so the graphics card's messages name the lines as written. */
const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (c) => c.replace(/[^\n]/g, ' ') || ' ');

interface Token {
  s: string;
  line: number;
}
const tokensOf = (code: string): Token[] => {
  const out: Token[] = [];
  let line = 1;
  for (const m of code.matchAll(/\n|[A-Za-z_]\w*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[uUfF]?|\+\+|--|[-+*/%<>=!&|^]=|&&|\|\||\^\^|<<|>>|[^\s\w]/g)) {
    if (m[0] === '\n') line++;
    else out.push({ s: m[0], line });
  }
  return out;
};

class Refused extends Error {}
const no = (line: number, why: string): never => {
  throw new Refused(`Line ${line}: ${why}`);
};

/** The index after the bracket that closes the one at `i`. */
const past = (t: Token[], i: number, open: string, close: string): number => {
  let depth = 0;
  for (let k = i; k < t.length; k++) {
    if (t[k].s === open) depth++;
    else if (t[k].s === close && --depth === 0) return k + 1;
  }
  return no(t[i].line, `"${open}" is never closed`);
};

const LOOP = 'a loop is written for (int i = 0; i < 24; i++) { … }: whole numbers written out, and { } round its body';
/** How often the loop at `i` ("for") turns, its counter, and where its body starts. */
const loopAt = (t: Token[], i: number) => {
  const end = t[i + 1]?.s === '(' ? past(t, i + 1, '(', ')') : no(t[i].line, LOOP);
  const head = t.slice(i + 2, end - 1).map((x) => x.s).join(' ');
  const m = /^int (\w+) = (- )?(\d+) ; \1 (<|<=|>|>=) (- )?(\d+) ; (?:\1 (\+\+|--)|(\+\+|--) \1|\1 (\+=|-=) (\d+))$/.exec(head);
  if (!m || t[end]?.s !== '{') return no(t[i].line, LOOP);
  const from = Number(m[3]) * (m[2] ? -1 : 1);
  const to = Number(m[6]) * (m[5] ? -1 : 1);
  const down = (m[7] ?? m[8] ?? m[9])[0] === '-';
  const step = Number(m[10] ?? 1);
  if (step < 1 || down !== m[4].startsWith('>')) return no(t[i].line, 'this loop would never end');
  const span = (down ? from - to : to - from) + (m[4].length === 2 ? 1 : 0);
  const turns = Math.max(0, Math.ceil(span / step));
  if (turns > MAX_TURNS) return no(t[i].line, `this loop turns ${turns} times; ${MAX_TURNS} is the most`);
  return { counter: m[1], turns, body: end };
};

/** What the tokens cost one pixel, loops turned and functions called; throws where they cannot be added up. */
const costOf = (t: Token[], functions: Map<string, Token[][]>, calling: string[], helpers: Record<string, number>): number => {
  let cost = 0;
  for (let i = 0; i < t.length; i++) {
    const { s, line } = t[i];
    cost += 0.01;
    if (s === 'for') {
      const { counter, turns, body } = loopAt(t, i);
      const end = past(t, body, '{', '}');
      const inside = t.slice(body + 1, end - 1);
      inside.forEach((x, k) => {
        if (x.s !== counter) return;
        // In brackets it is still the counter: (i) = 0.
        let [before, after] = [k - 1, k + 1];
        while (inside[before]?.s === '(' && inside[after]?.s === ')') [before, after] = [before - 1, after + 1];
        if (/^([-+*/%&|^]?=|\+\+|--)$/.test(inside[after]?.s ?? '') || /^(\+\+|--|int)$/.test(inside[before]?.s ?? '')) no(x.line, `${counter} is the loop's own counter: do not change it inside`);
      });
      cost += turns * (0.05 + costOf(inside, functions, calling, helpers));
      i = end - 1;
    } else if (t[i + 1]?.s === '(') {
      if (functions.has(s)) {
        if (calling.includes(s)) no(line, `${s} calls itself, which GLSL does not allow`);
        cost += Math.max(...functions.get(s)!.map((body) => costOf(body, functions, [...calling, s], helpers)));
      } else cost += Object.hasOwn(helpers, s) ? helpers[s] : 0;
    }
    // Added up as it goes: calls inside calls could otherwise take this check itself forever.
    if (cost > MAX_COST) no(line, 'this is too much work for one pixel: fewer turns of the loops, or fewer looks at the picture and noises in them');
  }
  return cost;
};

/** The functions written, by name, each with its body; refuses what cannot be there. */
const functionsOf = (t: Token[], helpers: Record<string, number>) => {
  const functions = new Map<string, Token[][]>();
  for (let i = 0; i < t.length; i++) {
    if (t[i].s === '{') i = past(t, i, '{', '}') - 1;
    else if (/^[A-Za-z_]\w*$/.test(t[i].s) && t[i + 1]?.s === '(' && /^\w+$/.test(t[i - 1]?.s ?? '')) {
      const name = t[i].s;
      const args = past(t, i + 1, '(', ')');
      if (t[args]?.s !== '{') continue;
      if (Object.hasOwn(helpers, name) || WORDS.has(name)) no(t[i].line, `there is a ${name} already: give yours another name`);
      const end = past(t, args, '{', '}');
      functions.set(name, [...(functions.get(name) ?? []), t.slice(args + 1, end - 1)]);
      i = end - 1;
    }
  }
  return functions;
};

const checkCode = (raw: string, { entry, helpers, look }: Sort): string | null => {
  if (raw.length > MAX_CODE) return `The code is ${raw.length} characters; ${MAX_CODE} is the most.`;
  const code = withoutComments(raw);
  const strange = /[^\t\n\r\x20-\x7e]|[#\\"'`$@]/.exec(code);
  if (strange) return `Line ${code.slice(0, strange.index).split('\n').length}: "${strange[0]}" cannot be in the code${strange[0] === '#' ? ' (no #define, #version or #extension; const works)' : ''}.`;
  try {
    const t = tokensOf(code);
    for (const { s, line } of t) {
      if (Object.hasOwn(REFUSED, s)) no(line, `${s} cannot be used: ${REFUSED[s]}`);
      if (/^(gl_|dh_|webgl_|_webgl_|texture|texel|image)|[siu]?sampler|__/i.test(s)) no(line, `${s} cannot be used: ${look}`);
    }
    const functions = functionsOf(t, helpers);
    if (!new RegExp(`\\bvec4\\s+${entry}\\s*\\(\\s*(in\\s+)?vec2\\s+\\w+\\s*\\)\\s*\\{`).test(code)) return `The code needs vec4 ${entry}(vec2 uv) { … }, which returns the colour at uv.`;
    costOf(functions.get(entry)![0], functions, [entry], helpers);
    // One not called from there is compiled all the same.
    for (const [name, bodies] of functions) for (const body of bodies) costOf(body, functions, [name], helpers);
    return null;
  } catch (err) {
    if (err instanceof Refused) return `${err.message}.`;
    throw err;
  }
};

const checkSettings = (settings: unknown, { given }: Sort): string | null => {
  if (settings === undefined) return null;
  if (!isObj(settings)) return 'settings is {name: {kind, def, …}}.';
  const names = Object.keys(settings);
  if (names.length > MAX_SETTINGS) return `${MAX_SETTINGS} settings are the most; this has ${names.length}.`;
  for (const name of names) {
    const s = settings[name];
    if (!/^[a-z][a-zA-Z0-9]{0,23}$/.test(name) || given.includes(name) || WORDS.has(name) || Object.hasOwn(REFUSED, name)) return `A setting cannot be called "${name}": a small letter first, then letters and digits, and no word GLSL or Dhvani has.`;
    if (!isObj(s) || !KINDS.includes(s.kind as MadeKind)) return `Setting "${name}": kind is ${KINDS.join(', ')}.`;
    const right =
      s.kind === 'number' ? Number.isFinite(s.def) : s.kind === 'color' ? isColor(s.def) : s.kind === 'switch' ? typeof s.def === 'boolean' : Array.isArray(s.def) && s.def.length === 2 && s.def.every(Number.isFinite);
    if (!right) return `Setting "${name}": def is ${{ number: 'a number', color: '"#rrggbb" or "#rrggbbaa"', switch: 'true or false', point: '[x, y], each 0-1 across and down' }[s.kind as MadeKind]}.`;
    if (s.kind === 'number' && [s.min, s.max].some((v) => v !== undefined && !Number.isFinite(v))) return `Setting "${name}": min and max are numbers.`;
    if (s.kind === 'number' && Number(s.min ?? -Infinity) >= Number(s.max ?? Infinity)) return `Setting "${name}": min is under max.`;
  }
  return null;
};

const checkAs = (raw: unknown, as: Sort): string | null => {
  const a = as.entry === 'effect' ? 'An effect' : 'A transition';
  if (!isObj(raw)) return `${a} is {name, code, settings}.`;
  if (typeof raw.name !== 'string' || !raw.name.trim()) return `${a} needs a name.`;
  if (typeof raw.code !== 'string' || !raw.code.trim()) return `${a} needs its code.`;
  return checkSettings(raw.settings, as) ?? checkCode(raw.code, as);
};
/** What is wrong with an effect someone wrote, in words they can act on; null when it may run. */
export const checkMade = (raw: unknown): string | null => checkAs(raw, EFFECT);
/** The same for a transition. */
export const checkTransition = (raw: unknown): string | null => checkAs(raw, TRANSITION);

const words = (v: unknown, most: number) => (typeof v === 'string' ? v.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, most) : '');
const known = new Map<string, MadeEffect | null>();
const cleanAs = (raw: unknown, check: (raw: unknown) => string | null): MadeEffect | null => {
  if (!isObj(raw)) return null;
  const key = JSON.stringify([check === checkMade, raw.id, raw.name, raw.about, raw.code, raw.settings]);
  if (key.length > 40_000) return null;
  const had = known.get(key);
  if (had !== undefined) return had;
  const made: MadeEffect | null = check(raw)
    ? null
    : {
        id: words(raw.id, 80) || words(raw.name, 60),
        name: words(raw.name, 60),
        ...(words(raw.about, 200) && { about: words(raw.about, 200) }),
        code: String(raw.code),
        settings: Object.fromEntries(
          Object.entries((raw.settings ?? {}) as Record<string, MadeSetting>).map(([name, s]) => [
            name,
            { kind: s.kind, ...(words(s.label, 40) && { label: words(s.label, 40) }), def: Array.isArray(s.def) ? s.def.slice(0, 2) : s.def, ...(s.kind === 'number' && s.min !== undefined && { min: s.min }), ...(s.kind === 'number' && s.max !== undefined && { max: s.max }) },
          ])
        ),
      };
  if (known.size > 500) known.clear();
  known.set(key, made);
  return made;
};
/** An effect from untrusted JSON (a project, the kept ones), or null when it may not run. The same one is read once. */
export const cleanMade = (raw: unknown): MadeEffect | null => cleanAs(raw, checkMade);
/** A transition from untrusted JSON, or null. */
export const cleanTransition = (raw: unknown): MadeEffect | null => cleanAs(raw, checkTransition);

/** Whether it moves by itself: its code reads the time. */
export const madeMoves = (made: MadeEffect | undefined): boolean => Boolean(made && /\btime\b/.test(withoutComments(made.code)));

const ONE_PICTURE = `vec4 picEdge(vec2 uv) { vec2 half_px = 0.5 / vec2(textureSize(u_src, 0)); uv = clamp(uv, half_px, 1.0 - half_px); return dh_plain(texture(u_src, vec2(uv.x, 1.0 - uv.y))); }
vec4 pic(vec2 uv) { return any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0))) ? vec4(0.0) : picEdge(uv); }`;
/** The picture that plays is u_src, the other one held still u_saved; dh_after says the one that plays is the one after. */
const TWO_PICTURES = `uniform sampler2D u_saved;
uniform float progress, dh_after;
vec4 dh_live(vec2 uv) { vec2 half_px = 0.5 / vec2(textureSize(u_src, 0)); uv = clamp(uv, half_px, 1.0 - half_px); return dh_plain(texture(u_src, vec2(uv.x, 1.0 - uv.y))); }
vec4 dh_held(vec2 uv) { vec2 half_px = 0.5 / vec2(textureSize(u_saved, 0)); uv = clamp(uv, half_px, 1.0 - half_px); return dh_plain(texture(u_saved, vec2(uv.x, 1.0 - uv.y))); }
vec4 fromEdge(vec2 uv) { return dh_after > 0.5 ? dh_held(uv) : dh_live(uv); }
vec4 toEdge(vec2 uv) { return dh_after > 0.5 ? dh_live(uv) : dh_held(uv); }
bool dh_outside(vec2 uv) { return any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0))); }
vec4 from(vec2 uv) { return dh_outside(uv) ? vec4(0.0) : fromEdge(uv); }
vec4 to(vec2 uv) { return dh_outside(uv) ? vec4(0.0) : toEdge(uv); }`;
const TYPES: Record<MadeKind, string> = { number: 'float', color: 'vec4', point: 'vec2', switch: 'bool' };
/**
 * The whole shader. Colours are plain (not multiplied by their alpha) in the
 * code, and uv runs across and down from the top left, as a person thinks of
 * a picture; the engine's own are turned to that and back here.
 */
export const madeShader = (made: MadeEffect): string => `#version 300 es
precision highp float;
precision highp int;
in vec2 v_uv;
out vec4 dh_out;
uniform sampler2D u_src;
uniform vec2 size;
uniform float time;
${Object.entries(made.settings).map(([name, s]) => `uniform ${TYPES[s.kind]} ${name};`).join('\n')}
vec4 dh_plain(vec4 c) { return vec4(c.a > 0.0 ? c.rgb / c.a : vec3(0.0), c.a); }
${sortOf(made.code) === TRANSITION ? TWO_PICTURES : ONE_PICTURE}
float rand(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec2 a = i.xy + i.z * vec2(37.0, 17.0), b = a + vec2(37.0, 17.0);
  float lo = mix(mix(rand(a), rand(a + vec2(1, 0)), f.x), mix(rand(a + vec2(0, 1)), rand(a + vec2(1, 1)), f.x), f.y);
  float hi = mix(mix(rand(b), rand(b + vec2(1, 0)), f.x), mix(rand(b + vec2(0, 1)), rand(b + vec2(1, 1)), f.x), f.y);
  return mix(lo, hi, f.z);
}
float noise(vec2 p) { return noise(vec3(p, 0.0)); }
float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int k = 0; k < 5; k++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s / 0.96875; }
float fbm(vec2 p) { return fbm(vec3(p, 0.0)); }
vec3 hsv(vec3 c) { vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0); return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
mat2 spin(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }
#line 1
${withoutComments(made.code)}
void main() {
  vec4 c = ${sortOf(made.code).entry}(vec2(v_uv.x, 1.0 - v_uv.y));
  // A sum gone wrong (0.0 / 0.0) is clear, not a hole that blurs spread.
  c = mix(vec4(0.0), clamp(c, 0.0, 1.0), equal(c, c));
  dh_out = vec4(c.rgb * c.a, c.a);
}
`;

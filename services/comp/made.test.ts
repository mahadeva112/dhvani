import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_CODE, checkMade, cleanMade, madeMoves, madeShader, type MadeEffect } from './made.ts';
import { madeUniforms, paramsOf } from './effects.ts';
import { normalizeComp } from './model.ts';
import { layerIsStill } from './render.ts';
import { unreadIn } from './unread.ts';

const effect = (body: string, before = '') => ({ id: 'x', name: 'X', code: `${before}\nvec4 effect(vec2 uv) {\n${body}\n}` });
const says = (raw: unknown, what: RegExp) => assert.match(checkMade(raw) ?? 'nothing wrong', what);

test('ordinary effects may run: loops, functions of their own, arrays, structs', () => {
  const fine = [
    effect('return pic(uv);'),
    effect('vec4 s = vec4(0.0); for (int i = -4; i <= 4; i++) { for (int j = -4; j <= 4; ++j) { s += pic(uv + vec2(i, j) / size); } } return s / 81.0;'),
    effect('float g = 0.0; for (int i = 0; i < 200; i += 2) { g += pic(mix(uv, vec2(0.5), float(i) / 200.0)).a; } return vec4(vec3(1.0), g / 100.0);'),
    effect('for (int i = 9; i > 0; i--) { if (uv.x > 0.5) { break; } } return wave(uv, 3.0) + hot(uv);', 'const vec3 TINT = vec3(1.0, 0.5, 0.2); // warm: "ধ্যান"\nvec4 wave(vec2 p, float n) { return pic(p + 0.01 * sin(p.yx * n + time)); }\nvec4 hot(vec2 p) { return vec4(TINT * fbm(p * 8.0), 0.2); }'),
    effect('float w[3] = float[3](1.0, 2.0, 1.0); Spot s = Spot(uv, 0.1); return vec4(w[1] * s.r);', 'struct Spot { vec2 at; float r; };'),
  ];
  for (const made of fine) assert.equal(checkMade(made), null, made.code);
});

test('work that has no end, or too much of it, is refused with its line', () => {
  says(effect('while (true) {} return vec4(0.0);'), /Line 3: while .* for loop with fixed ends/);
  says(effect('for (int i = 0; i < 10; i--) { } return vec4(0.0);'), /Line 3: this loop would never end/);
  says(effect('for (int i = 0; i < 10; i += 0) { } return vec4(0.0);'), /never end/);
  says(effect('for (int i = 0; i < 10; i++) {\n i = 0; } return vec4(0.0);'), /Line 4: i is the loop's own counter/);
  says(effect('for (int i = 0; i < 10; i++) { --i; } return vec4(0.0);'), /own counter/);
  says(effect('for (int i = 0; i < 10; i++) { ((i)) = 0; } return vec4(0.0);'), /own counter/);
  says(effect('for (int i = 0; i < 10; i++) { --(i); } return vec4(0.0);'), /own counter/);
  assert.equal(checkMade(effect('float g = 0.0; for (int i = 0; i < 10; i++) { if (i == 3 || (i) >= 7) { g += float(i); } } return vec4(g);')), null);
  says(effect('for (int i = 0; i < 10; i++) { int i = 3; } return vec4(0.0);'), /own counter/);
  says(effect('int n = 9; for (int i = 0; i < n; i++) { } return vec4(0.0);'), /whole numbers written out/);
  says(effect('for (float f = 0.0; f < 1.0; f += 0.1) { } return vec4(0.0);'), /whole numbers written out/);
  says(effect('for (int i = 0; i < 9; i++) pic(uv); return vec4(0.0);'), /round its body/);
  says(effect('for (int i = 0; i < 100000; i++) { } return vec4(0.0);'), /256 is the most/);
  says(effect('vec4 s; for (int i = 0; i < 40; i++) { for (int j = 0; j < 40; j++) { s += pic(uv); } } return s;'), /too much work/);
  // Hidden in functions, called by functions.
  says(effect('return a(uv) + a(uv);', 'vec4 c(vec2 p) { vec4 s; for (int i = 0; i < 20; i++) { s += pic(p); } return s; }\nvec4 b(vec2 p) { vec4 s; for (int i = 0; i < 20; i++) { s += c(p); } return s; }\nvec4 a(vec2 p) { return b(p); }'), /too much work/);
  says(effect('return a(uv);', 'vec4 b(vec2 p);\nvec4 a(vec2 p) { return b(p); }\nvec4 b(vec2 p) { return a(p); }'), /calls itself/);
  // Calls doubled over and over: the check itself must be quick.
  const doubled = Array.from({ length: 30 }, (_, k) => `float f${k}(float x) { return ${k ? `f${k - 1}(x) + f${k - 1}(x)` : 'x'}; }`).join('\n');
  const began = performance.now();
  says(effect('return vec4(f29(uv.x));', doubled), /too much work/);
  assert.ok(performance.now() - began < 1000);
});

test('nothing reaches past the picture given, and tricks to hide it are refused', () => {
  says(effect('return texture(u_src, uv);'), /pic\(uv\)/);
  says(effect('return vec4(gl_FragCoord.xy, 0.0, 1.0);'), /gl_FragCoord cannot be used/);
  says(effect('return pic(uv);', '#define while for'), /Line 1: "#" cannot be in the code/);
  says(effect('return pic(uv);', 'uniform sampler2D other;'), /uniform cannot be used/);
  says(effect('return pic(uv);', 'void set(inout int i) { i = 0; }'), /inout cannot be used/);
  says(effect('return pic(uv);', 'void main() {}'), /main cannot be used/);
  says(effect('return pic(uv);', 'vec4 pic(vec2 p) { return vec4(1.0); }'), /there is a pic already/);
  says(effect('return pic(uv);\\\n'), /cannot be in the code/);
  says({ name: 'X', code: 'vec4 other(vec2 uv) { return pic(uv); }' }, /needs vec4 effect/);
  says({ name: 'X', code: `vec4 effect(vec2 uv) { return pic(uv); }${' '.repeat(MAX_CODE)}` }, /6000 is the most/);
  says({ name: '', code: 'x' }, /needs a name/);
  says(effect('return pic(uv);', 'float a(float x) { return x;'), /never closed/);
});

test('settings are checked, and each says what it should be', () => {
  const made = (settings: unknown) => ({ ...effect('return pic(uv);'), settings });
  assert.equal(checkMade(made({ amount: { kind: 'number', def: 5, min: 0, max: 10 }, glow: { kind: 'color', def: '#ffcc00' }, at: { kind: 'point', def: [0.5, 0.2] }, soft: { kind: 'switch', def: true } })), null);
  for (const name of ['Amount', 'time', 'pic', 'uv', 'float', 'a_b', 'while', '__proto__x']) says(made({ [name]: { kind: 'number', def: 1 } }), /cannot be called/);
  says(made({ a: { kind: 'text', def: 'x' } }), /kind is number, color, point, switch/);
  says(made({ a: { kind: 'color', def: 'red' } }), /def is "#rrggbb"/);
  says(made({ a: { kind: 'point', def: [1] } }), /\[x, y\]/);
  says(made({ a: { kind: 'number', def: 1, min: 5, max: 2 } }), /min is under max/);
  says(made(Object.fromEntries(Array.from({ length: 13 }, (_, k) => [`s${k}`, { kind: 'number', def: 1 }]))), /12 settings are the most/);
});

const GLOW: MadeEffect = {
  id: 'g', name: 'Warm glow', about: 'Light round the letters', code: 'vec4 effect(vec2 uv) { return pic(uv) + tint * amount * sin(time); }',
  settings: { amount: { kind: 'number', def: 2, min: 0, max: 4 }, tint: { kind: 'color', def: '#ff8000' }, at: { kind: 'point', def: [0.5, 0.25] }, on: { kind: 'switch', def: true } },
};

test('a layer carries the whole effect, and one that may not run is left out and named', () => {
  const layer = (made: unknown, p = {}) => ({ id: 'a', type: 'solid', solid: { color: '#ffffff', w: 9, h: 9 }, effects: [{ type: 'custom', made, p }] });
  const comp = normalizeComp({ layers: [layer(GLOW, { amount: 3 })] })!;
  assert.deepEqual(comp.layers[0].effects![0].made, GLOW);
  assert.deepEqual(paramsOf(comp.layers[0].effects![0]), { amount: 2, tint: '#ff8000', at: [0.5, 0.25], on: true });
  const bad = { ...GLOW, code: GLOW.code.replace('{', '{ while (true) {}') };
  assert.deepEqual(normalizeComp({ layers: [layer(bad)] })!.layers[0].effects, []);
  assert.match(unreadIn({ layers: [layer(bad)] })[0], /left out: Line 1: while/);
  assert.match(unreadIn({ layers: [layer(undefined)] })[0], /give effect, its name/);
  assert.match(unreadIn({ layers: [layer(GLOW, { colour: 1 })] })[0], /Warm glow has no setting "colour" \(it has: amount, tint, at, on\)/);
  assert.deepEqual(unreadIn({ layers: [layer(GLOW, { amount: 1 })] }), []);
  // In the flow of nodes too.
  const flow = (effect: unknown) => normalizeComp({ layers: [layer(GLOW)], flow: { nodes: [{ id: 's', kind: 'scene', x: 0, y: 0 }, { id: 'e', kind: 'effect', a: 's', x: 0, y: 0, effect }], out: 'e' } })!.flow;
  assert.ok(flow({ type: 'custom', made: GLOW }));
  assert.equal(flow({ type: 'custom', made: bad }), undefined);
});

test('its settings go in as they are at that moment, held inside their ends', () => {
  const fx = { w: 960, h: 540, s: 0.5, pc: { t: 1 } };
  const at = madeUniforms(GLOW, { amount: { k: [{ t: 0, v: 0 }, { t: 2, v: 2 }] }, tint: '#0000ff80', on: false } as never, fx);
  assert.deepEqual(at.size, [1920, 1080]);
  assert.equal(at.time, 1);
  assert.equal(at.amount, 1);
  assert.deepEqual((at.tint as number[]).map((v) => Math.round(v * 100) / 100), [0, 0, 1, 0.5]);
  assert.deepEqual(at.at, [0.5, 0.25]);
  assert.equal(at.on, 0);
  assert.equal(madeUniforms(GLOW, { amount: 99 } as never, fx).amount, 4);
});

test('one that reads the time moves; one that does not is drawn once', () => {
  const still = cleanMade({ ...GLOW, code: 'vec4 effect(vec2 uv) { return pic(uv); // no time here\n}' })!;
  assert.equal(madeMoves(GLOW), true);
  assert.equal(madeMoves(still), false);
  const comp = (made: MadeEffect) => normalizeComp({ layers: [{ id: 'a', type: 'solid', solid: { color: '#ffffff', w: 9, h: 9 }, effects: [{ type: 'custom', made }] }] })!;
  assert.equal(layerIsStill(comp(GLOW), 'a'), false);
  assert.equal(layerIsStill(comp(still), 'a'), true);
});

test('the shader keeps the lines as written, so a message names the right one', () => {
  const code = '// a\n/* b\n c */ vec4 effect(vec2 uv) {\n return pic(uv);\n}';
  const shader = madeShader({ ...GLOW, code });
  const own = shader.slice(shader.indexOf('#line 1\n') + 8).split('\n');
  assert.equal(own[3].trim(), 'return pic(uv);');
  assert.match(shader, /uniform vec4 tint;/);
  assert.match(shader, /uniform bool on;/);
});

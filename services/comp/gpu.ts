/**
 * The GPU path of the motion engine: effects run as WebGL2 shaders on a
 * layer's picture, many times faster than reading and writing its pixels on
 * the CPU. Pictures stay premultiplied (as canvases keep them). Where WebGL2
 * is missing (tests, old machines) or a pass fails, the CPU path runs instead.
 */
import type { AnyCanvas, Ctx2D } from './canvas.ts';
import { madeShader, type MadeEffect } from './made.ts';

type GL = WebGL2RenderingContext;

export interface GpuJob {
  /** Shader passes, in order; each reads the picture so far (`src`) and may read the original (`orig`) or a saved one. */
  passes: GpuPass[];
  overlay?: AnyCanvas;
}
export interface GpuPass {
  /** One of the engine's own, or an effect made by an AI app. */
  shader: keyof typeof FRAGS | MadeEffect;
  uniforms?: Record<string, number | number[]>;
  /** Save this pass's result under a name, for a later pass to read as `u_saved`. */
  save?: string;
  /** Read a saved picture as `u_saved`. */
  read?: string;
}

let enabled = true;
/** Turns the GPU path off (or back on): every effect then runs on the CPU. */
export const setGpuEnabled = (on: boolean) => {
  enabled = on;
};

interface State {
  gl: GL;
  canvas: AnyCanvas;
  vao: WebGLVertexArrayObject;
  progs: Map<string, { p: WebGLProgram; u: Map<string, WebGLUniformLocation | null> }>;
  targets: { tex: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number }[];
  src: WebGLTexture;
  orig: WebGLTexture;
  saved: Map<string, { tex: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number }>;
  w: number;
  h: number;
}
let state: State | null | undefined;
let failed = false;

const VERT = `#version 300 es
out vec2 v_uv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  v_uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const HEAD = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform sampler2D u_src;
uniform sampler2D u_orig;
uniform sampler2D u_saved;
uniform vec2 u_size;
vec4 S(vec2 px) { return texture(u_src, px / u_size); }
vec4 Sc(vec2 px) { return texture(u_src, clamp(px, vec2(0.5), u_size - 0.5) / u_size); }
vec3 unpm(vec4 c) { return c.a > 0.0 ? c.rgb / c.a : vec3(0.0); }
float h21(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); vec3 u = f * f * (3.0 - 2.0 * f);
  float a = h21(i), b = h21(i + vec3(1,0,0)), c = h21(i + vec3(0,1,0)), d = h21(i + vec3(1,1,0));
  float e = h21(i + vec3(0,0,1)), f2 = h21(i + vec3(1,0,1)), g = h21(i + vec3(0,1,1)), h = h21(i + vec3(1,1,1));
  float z0 = mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  float z1 = mix(mix(e, f2, u.x), mix(g, h, u.x), u.y);
  return mix(z0, z1, u.z);
}
float fbm(vec3 p, int oct) {
  float s = 0.0, amp = 0.5, n = 0.0;
  for (int k = 0; k < 8; k++) { if (k >= oct) break; s += vnoise(p) * amp; n += amp; amp *= 0.5; p = p * 2.0 + vec3(17.1, -9.3, 0.0); }
  return s / max(n, 1e-4);
}
`;

/** The shaders, by name. Pixel positions are in canvas pixels with y down (as the CPU path has them). */
const FRAGS = {
  bend: `uniform vec2 center,shift;
uniform float radius;
void main(){
  vec2 p=vec2(v_uv.x,1.-v_uv.y)*u_size;
  p-=shift*(1.-smoothstep(0.,radius,distance(p,center+shift)));
  vec2 q=p/u_size;
  o=all(greaterThanEqual(q,vec2(0.)))&&all(lessThan(q,vec2(1.)))?texture(u_src,vec2(q.x,1.-q.y)):vec4(0.);
}`,
  composite: `uniform float blendKind, opacity;
void main() {
  vec4 bottom = texture(u_src,v_uv);
  vec4 top = texture(u_saved,v_uv)*opacity;
  if (blendKind == 6.) { o = bottom + top; return; }
  if (blendKind == 7.) { o = bottom*top.a; return; }
  if (blendKind == 8.) { o = bottom*(1.-top.a); return; }
  vec3 a = unpm(bottom), b = unpm(top);
  vec3 rgb = b;
  if (blendKind == 1.) rgb = a*b;
  if (blendKind == 2.) rgb = a+b-a*b;
  if (blendKind == 3.) rgb = mix(2.*a*b,1.-2.*(1.-a)*(1.-b),step(vec3(.5),a));
  if (blendKind == 4.) rgb = min(a,b);
  if (blendKind == 5.) rgb = max(a,b);
  if (blendKind == 9.) rgb = abs(a-b);
  if (blendKind == 10.) rgb = a+b-2.*a*b;
  o = vec4((1.-top.a)*bottom.rgb+(1.-bottom.a)*top.rgb+bottom.a*top.a*rgb,top.a+bottom.a*(1.-top.a));
}`,
  pin: `uniform vec3 rowA,rowB,rowC;
uniform vec2 center,shift;
uniform vec2 g0,g1,g2,g3,g4,g5,g6,g7,g8;
vec2 row(vec2 a, vec2 b, vec2 c, float t) {
  return t < 1. ? mix(a,b,t) : mix(b,c,t-1.);
}
uniform float radius;
void main() {
  vec2 p = vec2(v_uv.x,1.-v_uv.y)*u_size;
  vec2 grid = p / u_size * 2.;
  p -= row(row(g0,g1,g2,grid.x),row(g3,g4,g5,grid.x),row(g6,g7,g8,grid.x),grid.y);
  p -= shift*(1.-smoothstep(0.,radius,length(p-center)));
  vec3 q = vec3(p,1.);
  vec2 uv = vec2(dot(rowA,q),dot(rowB,q))/dot(rowC,q);
  o = all(greaterThanEqual(uv,vec2(0.))) && all(lessThan(uv,vec2(1.))) ?
      texture(u_src,vec2(uv.x,1.-uv.y)) : vec4(0.);
}`,
  // A picture laid on a flat thing: where each pixel comes from on it (rows of the way back, in its own shares). What is past the horizon is not there.
  sheet: `uniform vec3 rowA,rowB,rowC;
void main() {
  vec3 q = vec3(v_uv.x*u_size.x,(1.-v_uv.y)*u_size.y,1.);
  float z = dot(rowC,q);
  vec2 uv = vec2(dot(rowA,q),dot(rowB,q))/z;
  o = z > 0. && all(greaterThanEqual(uv,vec2(0.))) && all(lessThan(uv,vec2(1.))) ? texture(u_src,vec2(uv.x,1.-uv.y)) : vec4(0.);
}`,
  copy: `void main() { o = texture(u_src, v_uv); }`,
  // A luma matte: how bright each pixel is becomes how much shows (premultiplied, so its own alpha is already in).
  luma: `void main() { vec4 c = texture(u_src, v_uv); o = vec4(0.0, 0.0, 0.0, clamp(dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0)); }`,
  // One direction of a gaussian blur; sigma in pixels.
  blur: `uniform vec2 u_dir; uniform float u_sigma;
  void main() {
    vec2 px = v_uv * u_size;
    if (u_sigma < 0.3) { o = S(px); return; }
    float r = min(ceil(u_sigma * 3.0), 96.0);
    vec4 acc = vec4(0.0); float wsum = 0.0;
    for (float i = -96.0; i <= 96.0; i += 1.0) {
      if (abs(i) > r) continue;
      float w = exp(-0.5 * i * i / (u_sigma * u_sigma));
      acc += S(px + u_dir * i) * w; wsum += w;
    }
    o = acc / wsum;
  }`,
  // Samples along a line (directional blur, or a one-axis box).
  smear: `uniform vec2 u_dir; uniform float u_len;
  void main() {
    vec2 px = v_uv * u_size; vec4 acc = vec4(0.0);
    for (int k = 0; k < 48; k++) { float f = float(k) / 47.0 - 0.5; acc += S(px + u_dir * f * u_len); }
    o = acc / 48.0;
  }`,
  radial: `uniform vec2 u_center; uniform float u_amount; uniform float u_spin;
  void main() {
    vec2 px = v_uv * u_size; vec2 d = px - u_center; vec4 acc = vec4(0.0);
    for (int k = 0; k < 40; k++) {
      float f = float(k) / 39.0 - 0.5; vec2 q;
      if (u_spin > 0.5) { float a = radians(f * u_amount); q = u_center + mat2(cos(a), sin(a), -sin(a), cos(a)) * d; }
      else { q = u_center + d / (1.0 + f * u_amount / 100.0); }
      acc += S(q);
    }
    o = acc / 40.0;
  }`,
  // Glow: the blurred picture (u_src), coloured if asked, added over the original.
  glowAdd: `uniform float u_intensity; uniform vec4 u_color; uniform float u_useColor;
  void main() {
    vec4 g = texture(u_src, v_uv); vec4 base = texture(u_orig, v_uv);
    if (u_useColor > 0.5) g = vec4(u_color.rgb * g.a, g.a);
    o = min(base + g * u_intensity, vec4(1.0));
  }`,
  // Shadow: the blurred, moved alpha (u_src), coloured, behind the original.
  shadowUnder: `uniform vec4 u_color;
  void main() {
    float a = texture(u_src, v_uv).a * u_color.a; vec4 base = texture(u_orig, v_uv);
    o = base + vec4(u_color.rgb * a, a) * (1.0 - base.a);
  }`,
  offset: `uniform vec2 u_off; void main() { vec2 px = v_uv * u_size; o = S(px - u_off); }`,
  fill: `uniform vec4 u_color; uniform float u_amount;
  void main() { vec4 c = texture(u_src, v_uv); o = mix(c, vec4(u_color.rgb * c.a, c.a), u_amount); }`,
  tint: `uniform vec3 u_black; uniform vec3 u_white; uniform float u_amount;
  void main() {
    vec4 c = texture(u_src, v_uv); vec3 rgb = unpm(c);
    float l = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    o = vec4(mix(rgb, mix(u_black, u_white, l), u_amount) * c.a, c.a);
  }`,
  // Brightness, contrast, hue, saturation, lightness and invert, as the CSS filters the CPU path uses.
  color: `uniform float u_bright; uniform float u_contrast; uniform float u_hue; uniform float u_sat; uniform float u_invert;
  void main() {
    vec4 c = texture(u_src, v_uv); vec3 v = unpm(c);
    float a = radians(u_hue), cs = cos(a), sn = sin(a);
    mat3 hm = mat3(
      0.213 + cs * 0.787 - sn * 0.213, 0.213 - cs * 0.213 + sn * 0.143, 0.213 - cs * 0.213 - sn * 0.787,
      0.715 - cs * 0.715 - sn * 0.715, 0.715 + cs * 0.285 + sn * 0.140, 0.715 - cs * 0.715 + sn * 0.715,
      0.072 - cs * 0.072 + sn * 0.928, 0.072 - cs * 0.072 - sn * 0.283, 0.072 + cs * 0.928 + sn * 0.072);
    // Given column by column: hm is CSS's hue-rotate matrix as it stands.
    v = hm * v;
    float l = dot(v, vec3(0.2126, 0.7152, 0.0722));
    v = mix(vec3(l), v, u_sat);
    v *= u_bright;
    v = (v - 0.5) * u_contrast + 0.5;
    v = mix(v, 1.0 - v, u_invert);
    o = vec4(clamp(v, 0.0, 1.0) * c.a, c.a);
  }`,
  ramp: `uniform vec2 u_a; uniform vec2 u_b; uniform vec4 u_ca; uniform vec4 u_cb; uniform float u_radial; uniform float u_keep;
  void main() {
    vec2 px = v_uv * u_size; vec4 c = texture(u_src, v_uv); float t;
    if (u_radial > 0.5) t = length(px - u_a) / max(length(u_b - u_a), 1.0);
    else { vec2 d = u_b - u_a; t = dot(px - u_a, d) / max(dot(d, d), 1.0); }
    vec4 g = mix(u_ca, u_cb, clamp(t, 0.0, 1.0));
    o = mix(vec4(g.rgb * g.a * c.a, g.a * c.a) + c * (1.0 - g.a), c, u_keep);
  }`,
  noise: `uniform float u_scale; uniform float u_evo; uniform vec2 u_off; uniform float u_contrast; uniform float u_bright; uniform float u_opacity; uniform int u_oct;
  void main() {
    vec2 px = v_uv * u_size; vec4 c = texture(u_src, v_uv);
    vec2 cp = vec2(px.x, u_size.y - px.y);
    float v = fbm(vec3((cp - u_off) / u_scale, u_evo), u_oct);
    float n = clamp((v - 0.5) * u_contrast + 0.5 + u_bright, 0.0, 1.0);
    o = mix(c, vec4(vec3(n) * c.a, c.a), u_opacity);
  }`,
  displace: `uniform float u_amount; uniform float u_size2; uniform float u_evo; uniform vec2 u_off; uniform int u_oct;
  void main() {
    // The field in canvas pixels (y down), as the CPU path reads it; a move down is a move down the picture.
    vec2 px = v_uv * u_size; vec2 cp = vec2(px.x, u_size.y - px.y); vec2 q = (cp - u_off) / u_size2;
    vec2 d = vec2(fbm(vec3(q, u_evo), u_oct) - 0.5, fbm(vec3(q + vec2(31.4, -17.2), u_evo), u_oct) - 0.5) * 2.0 * u_amount;
    o = Sc(px + vec2(d.x, -d.y));
  }`,
  linearWipe: `uniform vec2 u_dir; uniform float u_at; uniform float u_feather;
  void main() {
    vec2 px = v_uv * u_size; float s = dot(px - u_size * 0.5, u_dir);
    float keep = u_feather > 0.5 ? smoothstep(u_at - u_feather, u_at, s) : step(u_at, s);
    o = texture(u_src, v_uv) * keep;
  }`,
  radialWipe: `uniform vec2 u_center; uniform float u_start; uniform float u_sweep; uniform float u_mode;
  void main() {
    vec2 px = v_uv * u_size; vec2 d = px - u_center;
    float a = atan(d.y, d.x) - u_start; a = mod(a + 12.566370, 6.283185);
    float gone;
    if (u_mode > 1.5) { float b = mod(a + 3.141593, 6.283185) - 3.141593; gone = step(abs(b), u_sweep * 0.5); }
    else if (u_mode > 0.5) gone = step(6.283185 - u_sweep, a);
    else gone = step(a, u_sweep);
    o = texture(u_src, v_uv) * (1.0 - gone);
  }`,
  // Stripes across the turned picture, as the CPU path draws them (from -u_phase, y down).
  blinds: `uniform float u_angle; uniform float u_width; uniform float u_c; uniform float u_phase;
  void main() {
    vec2 px = v_uv * u_size - u_size * 0.5; float y = -sin(u_angle) * px.x - cos(u_angle) * px.y;
    float f = fract((y + u_phase) / u_width);
    o = texture(u_src, v_uv) * step(u_c, f);
  }`,
  mosaic: `uniform vec2 u_blocks;
  void main() { vec2 cell = (floor(v_uv * u_blocks) + 0.5) / u_blocks; o = texture(u_src, cell); }`,
  chroma: `uniform vec2 u_off;
  void main() {
    vec2 px = v_uv * u_size; vec4 r = Sc(px - u_off); vec4 g = Sc(px); vec4 b = Sc(px + u_off);
    float a = max(max(r.a, g.a), b.a);
    o = vec4(r.r, g.g, b.b, a);
  }`,
  // An outline round what shows: the picture grown in every direction, coloured, behind it.
  outline: `uniform float u_r; uniform vec4 u_color;
  void main() {
    vec2 px = v_uv * u_size; float a = 0.0;
    for (int k = 0; k < 24; k++) { float t = float(k) / 24.0 * 6.283185; a = max(a, S(px + vec2(cos(t), sin(t)) * u_r).a); }
    vec4 base = texture(u_src, v_uv);
    o = base + vec4(u_color.rgb, 1.0) * a * u_color.a * (1.0 - base.a);
  }`,
};

const compile = (gl: GL, type: number, src: string) => {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
  return s;
};

/** A made effect the graphics card would not take: its own fault, so the engine's effects stay on the GPU. */
class MadeFault extends Error {}
const madeKey = (made: MadeEffect) => `made:${JSON.stringify([made.settings, made.code])}`;
const faults = new Map<string, string>();
const fault = (made: MadeEffect, why: string) => {
  if (faults.size > 200) faults.clear();
  faults.set(madeKey(made), why);
  return new MadeFault(why);
};
/** Why a made effect could not be drawn here; undefined while it can, or was not tried. */
export const madeFault = (made: MadeEffect): string | undefined => faults.get(madeKey(made));
/** Made effects kept ready at once: while one is being written every try is another. */
const MADE_KEPT = 40;

const program = (st: State, shader: GpuPass['shader']) => {
  const made = typeof shader === 'string' ? null : shader;
  const name = typeof shader === 'string' ? shader : madeKey(shader);
  let p = st.progs.get(name);
  if (p) return p;
  if (made && faults.has(name)) throw new MadeFault(faults.get(name));
  const gl = st.gl;
  const prog = gl.createProgram()!;
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
  try {
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, typeof shader === 'string' ? HEAD + FRAGS[shader] : madeShader(shader)));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link');
  } catch (err) {
    gl.deleteProgram(prog);
    // A card that went away meanwhile says nothing about the code.
    if (made && !gl.isContextLost()) throw fault(made, (err as Error).message.replace(/\0/g, '').trim());
    throw err;
  }
  if (made) {
    const old = [...st.progs.keys()].filter((k) => k.startsWith('made:'));
    for (const k of old.slice(0, Math.max(0, old.length - MADE_KEPT + 1))) {
      gl.deleteProgram(st.progs.get(k)!.p);
      st.progs.delete(k);
    }
  }
  p = { p: prog, u: new Map() };
  st.progs.set(name, p);
  return p;
};

const newTex = (gl: GL, w: number, h: number) => {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
};
const newTarget = (gl: GL, w: number, h: number) => {
  const tex = newTex(gl, w, h);
  const fb = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return { tex, fb, w, h };
};

const init = (): State | null => {
  if (failed) return null;
  try {
    const canvas: AnyCanvas | null =
      typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(4, 4) : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: 4, height: 4 }) : null;
    if (!canvas) return null;
    const gl = (canvas as OffscreenCanvas).getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: true }) as GL | null;
    if (!gl) return null;
    const st: State = { gl, canvas, vao: gl.createVertexArray()!, progs: new Map(), targets: [], src: newTex(gl, 4, 4), orig: newTex(gl, 4, 4), saved: new Map(), w: 0, h: 0 };
    if ('addEventListener' in canvas)
      (canvas as HTMLCanvasElement).addEventListener('webglcontextlost', () => {
        state = undefined;
      });
    return st;
  } catch {
    failed = true;
    return null;
  }
};

/** Whether effects can run on the GPU here. */
export const gpuAvailable = () => {
  if (!enabled) return false;
  if (state === undefined) state = init();
  return Boolean(state);
};

const resize = (st: State, w: number, h: number) => {
  if (st.w === w && st.h === h) return;
  const gl = st.gl;
  st.canvas.width = w;
  st.canvas.height = h;
  for (const t of st.targets) {
    gl.deleteTexture(t.tex);
    gl.deleteFramebuffer(t.fb);
  }
  for (const t of st.saved.values()) {
    gl.deleteTexture(t.tex);
    gl.deleteFramebuffer(t.fb);
  }
  st.saved.clear();
  st.targets = [newTarget(gl, w, h), newTarget(gl, w, h)];
  gl.bindTexture(gl.TEXTURE_2D, st.src);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindTexture(gl.TEXTURE_2D, st.orig);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  st.w = w;
  st.h = h;
};

/**
 * Runs `job` on the picture of `t` (w×h) and puts the result back on it.
 * Returns false (picture untouched) when the GPU cannot: the caller then
 * runs the CPU path.
 */
export const runGpu = (t: { canvas: AnyCanvas; ctx: Ctx2D }, job: GpuJob, w: number, h: number): boolean => {
  if (!gpuAvailable() || !job.passes.length) return false;
  const st = state!;
  const gl = st.gl;
  try {
    resize(st, w, h);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(st.vao);
    // The picture in: rows flipped so the GPU's y-up matches the canvas when drawn back.
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.bindTexture(gl.TEXTURE_2D, st.orig);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, t.canvas as TexImageSource);
    if (job.overlay) {
      gl.bindTexture(gl.TEXTURE_2D, st.src);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,job.overlay);
    }
    let read: WebGLTexture = st.orig;
    let ping = 0;
    job.passes.forEach((pass, k) => {
      const last = k === job.passes.length - 1;
      const pr = program(st, pass.shader);
      gl.useProgram(pr.p);
      const loc = (n: string) => {
        if (!pr.u.has(n)) pr.u.set(n, gl.getUniformLocation(pr.p, n));
        return pr.u.get(n)!;
      };
      const bindTex = (unit: number, tex: WebGLTexture, name: string) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.uniform1i(loc(name), unit);
      };
      bindTex(0, read, 'u_src');
      bindTex(1, st.orig, 'u_orig');
      if (job.overlay) bindTex(2,st.src,'u_saved');
      else if (pass.read && st.saved.get(pass.read)) bindTex(2, st.saved.get(pass.read)!.tex, 'u_saved');
      if (typeof pass.shader === 'string') gl.uniform2f(loc('u_size'), w, h);
      for (const [n, v] of Object.entries(pass.uniforms ?? {})) {
        const l = loc(n);
        if (!l) continue;
        if (typeof v === 'number') {
          if (n === 'u_oct') gl.uniform1i(l, v);
          else gl.uniform1f(l, v);
        } else if (v.length === 2) gl.uniform2f(l, v[0], v[1]);
        else if (v.length === 3) gl.uniform3f(l, v[0], v[1], v[2]);
        else gl.uniform4f(l, v[0], v[1], v[2], v[3]);
      }
      if (last && !pass.save) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      } else {
        let target = st.targets[ping];
        if (pass.save) {
          if (!st.saved.has(pass.save)) st.saved.set(pass.save, newTarget(gl, w, h));
          target = st.saved.get(pass.save)!;
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
        if (!pass.save) ping = 1 - ping;
        read = target.tex;
      }
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (last && pass.save) {
        // A saved last pass still has to reach the screen.
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        const cp = program(st, 'copy');
        gl.useProgram(cp.p);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, read);
        gl.uniform1i(gl.getUniformLocation(cp.p, 'u_src'), 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    });
    const own = job.passes.map((p) => p.shader).find((s) => typeof s !== 'string') as MadeEffect | undefined;
    if (own && gl.isContextLost()) {
      state = undefined;
      throw fault(own, 'the graphics card gave up on it: it is too much work for one picture');
    }
    const err = gl.getError();
    if (err !== gl.NO_ERROR && err !== gl.CONTEXT_LOST_WEBGL) throw new Error(`gl error ${err}`);
    // The result back on the layer's own canvas.
    t.ctx.save();
    t.ctx.setTransform(1, 0, 0, 1, 0, 0);
    t.ctx.globalAlpha = 1;
    t.ctx.globalCompositeOperation = 'copy';
    t.ctx.filter = 'none';
    t.ctx.drawImage(st.canvas as CanvasImageSource, 0, 0, w, h);
    t.ctx.restore();
    return true;
  } catch (e) {
    if (e instanceof MadeFault) return false;
    // Once a shader fails, this machine keeps to the CPU.
    console.warn('[comp] GPU effects off:', e);
    failed = true;
    state = null;
    return false;
  }
};

/**
 * How long a made effect takes on a full HD picture here, in milliseconds;
 * undefined where it cannot be drawn (madeFault says why).
 */
export const timeMade = (made: MadeEffect, uniforms: Record<string, number | number[]>, onto: { canvas: AnyCanvas; ctx: Ctx2D }): number | undefined => {
  const { width, height } = onto.canvas;
  const once = () => {
    const began = performance.now();
    if (!runGpu(onto, { passes: [{ shader: made, uniforms }] }, width, height)) return undefined;
    // Read back, or only the asking is timed.
    onto.ctx.getImageData(0, 0, 1, 1);
    return performance.now() - began;
  };
  // The first one also builds the shader.
  if (once() === undefined) return undefined;
  const [a, b, c] = [once() ?? 0, once() ?? 0, once() ?? 0];
  return Math.round(Math.max(Math.min(a, b), Math.min(Math.max(a, b), c)) * 10) / 10;
};

const modes = ['normal','multiply','screen','overlay','darken','lighten','add','mask','inverse','difference','exclusion'];
export function gpuComposite(target: {canvas:AnyCanvas;ctx:Ctx2D}, overlay:AnyCanvas, mode:string, opacity:number) {
  const blendKind = modes.indexOf(mode);
  if (blendKind < 0) return false;
  return runGpu(target,{overlay,passes:[{shader:'composite',uniforms:{blendKind,opacity}}]},target.canvas.width,target.canvas.height);
}

/** Shader names (for tests and the bench). */
export const GPU_SHADERS = Object.keys(FRAGS) as (keyof typeof FRAGS)[];

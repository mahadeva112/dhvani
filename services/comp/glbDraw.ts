/**
 * Draws 3D models (glb.ts) on the graphics card: metal and roughness as glTF
 * means them, pictures, bones, see-through parts, a main light with a fill
 * and an edge light, and surroundings that show in what shines. The camera is
 * the comp's own, so a model stands among the other 3D layers.
 */
import type { Ctx2D } from './canvas.ts';
import { boundsOf, bonesOf, drawnNodes, fitOf, ModelTrouble, parseGlb, poseOf, type GlbMaterial, type GlbPrimitive, type GlbScene, type GlbTexture } from './glb.ts';
import { apply, mul, type M4 } from './mat.ts';
import { SURROUNDINGS } from './model.ts';

type GL = WebGL2RenderingContext;
export type Surroundings = (typeof SURROUNDINGS)[number];

/* ---------- loaded models ---------- */

interface Loaded {
  scene: GlbScene;
  pictures: (ImageBitmap | null)[];
  fit: M4;
  dims: [number, number, number];
  gpu?: { gl: GL; buffers: WebGLBuffer[]; meshes: { vao: WebGLVertexArrayObject; count: number; flags: number[] }[][]; textures: Map<string, WebGLTexture>; bones: WebGLTexture };
}
const models = new Map<string, Loaded | 'loading' | { failed: string }>();
const pending = new Map<string, Promise<void>>();
/** Told when one is ready to draw: the pictures' own event, which every preview hears. */
const LOADED = 'dhvani:plate-loaded';
const MOST_KEPT = 6;

const bytesOf = (src: string): Uint8Array => {
  const raw = atob(src.slice(src.indexOf(',') + 1));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};
const readModel = async (src: string): Promise<Loaded> => {
  const scene = parseGlb(bytesOf(src));
  const pictures = await Promise.all(
    scene.images.map(async (i) => {
      try {
        return await createImageBitmap(new Blob([i.bytes as BlobPart], { type: i.mime }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      } catch {
        return null;
      }
    })
  );
  return { scene, pictures, ...fitOf(boundsOf(scene, poseOf(scene, 0, 0))) };
};
/** Reads a model once; done when it can be drawn, or cannot be. */
export const loadModel = (src: string): Promise<void> => {
  const had = models.get(src);
  if (had) {
    if (had !== 'loading') {
      models.delete(src);
      models.set(src, had);
    }
    return pending.get(src) ?? Promise.resolve();
  }
  if (typeof createImageBitmap === 'undefined') return Promise.resolve();
  models.set(src, 'loading');
  const work = readModel(src)
    .then(
      (m) => void models.set(src, m),
      (err) => void models.set(src, { failed: err instanceof ModelTrouble ? err.message : 'This 3D model could not be read.' })
    )
    .finally(() => {
      pending.delete(src);
      for (const [key, m] of models) {
        if (models.size <= MOST_KEPT) break;
        if (key === src || m === 'loading') continue;
        if ('scene' in m) {
          forget(m);
          m.pictures.forEach((p) => p?.close());
        }
        models.delete(key);
      }
      if (typeof window !== 'undefined') window.dispatchEvent(new Event(LOADED));
    });
  pending.set(src, work);
  return work;
};
export const modelLoaded = (src: string | undefined): boolean => {
  const m = src ? models.get(src) : undefined;
  return Boolean(m && m !== 'loading' && 'scene' in m);
};
/** Why a model cannot be drawn, in words; null while it can or may yet. */
export const modelTrouble = (src: string): string | null => {
  const m = models.get(src);
  return m && m !== 'loading' && 'failed' in m ? m.failed : null;
};

/* ---------- the graphics card ---------- */

const VERTEX = `#version 300 es
precision highp float;
precision highp sampler2D;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 uv0;
layout(location=3) in vec2 uv1;
layout(location=4) in vec4 color;
layout(location=5) in vec4 joints;
layout(location=6) in vec4 weights;
uniform mat4 world, part;
uniform mat3 turn;
uniform bool boned;
uniform sampler2D bones;
uniform vec3 eye, rightAxis, downAxis, forwardAxis;
uniform vec2 lens, range;
out vec3 at, facing;
out vec2 a, b;
out vec4 tint;
mat4 bone(float n) { int k = int(n); return mat4(texelFetch(bones, ivec2(0, k), 0), texelFetch(bones, ivec2(1, k), 0), texelFetch(bones, ivec2(2, k), 0), texelFetch(bones, ivec2(3, k), 0)); }
void main() {
  mat4 m = part;
  if (boned) {
    float sum = max(0.0001, dot(weights, vec4(1.0)));
    m = (bone(joints.x) * weights.x + bone(joints.y) * weights.y + bone(joints.z) * weights.z + bone(joints.w) * weights.w) / sum;
  }
  vec4 p = world * (m * vec4(position, 1.0));
  at = p.xyz;
  facing = turn * (transpose(inverse(mat3(m))) * normal);
  a = uv0; b = uv1; tint = color;
  vec3 v = p.xyz - eye;
  float d = dot(v, forwardAxis);
  gl_Position = vec4(lens * vec2(dot(v, rightAxis), -dot(v, downAxis)), (range.x + range.y) / (range.y - range.x) * d - 2.0 * range.x * range.y / (range.y - range.x), d);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 at, facing;
in vec2 a, b;
in vec4 tint;
out vec4 o;
uniform vec3 eye;
uniform vec4 base;
uniform vec3 emissive;
uniform vec2 metalRough;
uniform float normalScale, occlusion, cutoff, exposure;
uniform bool masked, blended, unlit, flatShadow;
uniform bvec4 has;
uniform bool hasOcc, hasTint;
uniform sampler2D baseMap, roughMap, normalMap, emissiveMap, occMap;
uniform mat3 basePlace, roughPlace, normalPlace, emissivePlace, occPlace;
uniform bvec4 second;
uniform bool secondOcc;
uniform int around, lightKind;
uniform vec3 lightAt, lightTo;
uniform vec4 light, fill, rim;
uniform vec3 fillAt;
uniform float cone;
const float PI = 3.14159265;
vec2 on(mat3 place, bool other) { return (place * vec3(other ? b : a, 1.0)).xy; }
// Light from a patch of the surroundings; what is rough sees it wide and faint.
vec3 patch_(vec3 d, vec3 to, float size, float rough, vec3 c) {
  float x = dot(d, normalize(to)), soft = mix(0.02, 0.95, rough);
  return c * smoothstep(cos(size) - soft, cos(size) + soft * 0.25 + 0.001, x) * mix(1.0, 0.42, rough);
}
// d points away from the surface; y is down.
vec3 surround(vec3 d, float rough) {
  float up = -d.y;
  float k = mix(6.0, 1.3, rough);
  float sky = 1.0 / (1.0 + exp(-up * k * 2.0));
  if (around == 1) {
    vec3 c = mix(vec3(0.30, 0.27, 0.22), mix(vec3(0.72, 0.78, 0.84), vec3(0.24, 0.44, 0.82), clamp(up * 1.3, 0.0, 1.0) * (1.0 - 0.6 * rough)), sky);
    return c + patch_(d, vec3(-0.5, -0.75, -0.45), 0.09, rough, vec3(6.0, 5.6, 4.9)) * mix(1.0, 0.07, rough);
  }
  if (around == 2) {
    vec3 c = mix(vec3(0.11, 0.07, 0.09), mix(vec3(0.85, 0.36, 0.15), vec3(0.13, 0.14, 0.34), clamp(up * 1.6 + 0.1, 0.0, 1.0) * (1.0 - 0.5 * rough)), sky);
    return c + patch_(d, vec3(-0.8, -0.12, 0.25), 0.16, rough, vec3(4.2, 1.9, 0.7)) * mix(1.0, 0.14, rough) + patch_(d, vec3(0.7, -0.3, -0.6), 0.5, rough, vec3(0.35, 0.22, 0.45));
  }
  if (around == 3) {
    vec3 c = mix(vec3(0.015, 0.016, 0.03), vec3(0.03, 0.04, 0.09), sky);
    return c + patch_(d, vec3(-0.85, -0.2, -0.3), 0.34, rough, vec3(1.9, 0.25, 1.5)) + patch_(d, vec3(0.85, -0.1, -0.25), 0.34, rough, vec3(0.15, 1.1, 2.0)) + patch_(d, vec3(0.0, -1.0, -0.2), 0.3, rough, vec3(0.5, 0.5, 0.7));
  }
  // A light tent: grey below, a bright band round the middle, soft boxes over it and at both sides.
  vec3 c = mix(vec3(0.13), vec3(0.42, 0.43, 0.45), sky) + 0.22 * exp(-up * up * mix(14.0, 2.0, rough));
  c += patch_(d, vec3(0.0, -1.0, -0.35), 0.55, rough, vec3(0.75));
  c += patch_(d, vec3(-0.95, -0.25, -0.35), 0.34, rough, vec3(0.62, 0.61, 0.59));
  c += patch_(d, vec3(0.95, -0.15, -0.15), 0.24, rough, vec3(0.42, 0.45, 0.49));
  return c + patch_(d, vec3(0.1, -0.2, 1.0), 0.4, rough, vec3(0.3));
}
float spread(float n_h, float r) { float q = r * r, e = n_h * n_h * (q * q - 1.0) + 1.0; return q * q / (PI * e * e + 1e-6); }
float hidden(float n_v, float n_l, float r) { float k = (r + 1.0) * (r + 1.0) / 8.0; return 0.25 / ((n_v * (1.0 - k) + k) * (n_l * (1.0 - k) + k) + 1e-5); }
vec3 lit(vec3 n, vec3 v, vec3 l, vec3 albedo, vec3 f0, float rough) {
  float n_l = max(dot(n, l), 0.0);
  if (n_l <= 0.0) return vec3(0.0);
  vec3 h = normalize(v + l);
  float n_v = max(dot(n, v), 1e-3);
  vec3 f = f0 + (1.0 - f0) * pow(1.0 - max(dot(v, h), 0.0), 5.0);
  return ((1.0 - f) * albedo / PI + f * spread(max(dot(n, h), 0.0), rough) * hidden(n_v, n_l, rough)) * n_l * PI;
}
// Khronos' PBR Neutral: colours stay as painted, only what is brighter than the screen is brought in.
vec3 neutral(vec3 c) {
  float x = min(c.r, min(c.g, c.b)), off = x < 0.08 ? x - 6.25 * x * x : 0.04;
  c -= off;
  float peak = max(c.r, max(c.g, c.b));
  if (peak < 0.76) return c;
  float d = 0.24, made = 1.0 - d * d / (peak + d - 0.76);
  c *= made / peak;
  return mix(c, vec3(made), 1.0 - 1.0 / (0.15 * (peak - made) + 1.0));
}
vec3 srgb(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec4 c = base * (hasTint ? tint : vec4(1.0));
  if (has.x) c *= texture(baseMap, on(basePlace, second.x));
  if (masked && c.a < cutoff) discard;
  float alpha = blended ? c.a : 1.0;
  if (flatShadow) { o = vec4(0.0, 0.0, 0.0, alpha); return; }
  if (unlit) { o = vec4(srgb(c.rgb), 1.0) * alpha; return; }
  vec2 mr = metalRough;
  if (has.y) mr *= texture(roughMap, on(roughPlace, second.y)).bg;
  float metal = clamp(mr.x, 0.0, 1.0), rough = clamp(mr.y, 0.045, 1.0);
  vec3 v = normalize(eye - at), n = normalize(facing);
  // The side that is seen, whichever way it was made.
  if (dot(n, v) < 0.0 && !gl_FrontFacing) n = -n;
  if (has.z) {
    vec2 q = on(normalPlace, second.z);
    vec3 dx = dFdx(at), dy = dFdy(at);
    vec2 qx = dFdx(q), qy = dFdy(q);
    vec3 px = cross(dy, n), py = cross(n, dx);
    vec3 t = px * qx.x + py * qy.x, s = px * qx.y + py * qy.y;
    float most = max(dot(t, t), dot(s, s));
    if (most > 1e-20) {
      vec3 m = texture(normalMap, q).xyz * 2.0 - 1.0;
      m.xy *= normalScale;
      n = normalize(mat3(t / sqrt(most), s / sqrt(most), n) * m);
    }
  }
  vec3 albedo = c.rgb * (1.0 - metal), f0 = mix(vec3(0.04), c.rgb, metal);
  float n_v = max(dot(n, v), 1e-3);
  // What comes back from all round, by Karis' fit.
  vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a004 = min(r.x * r.x, exp2(-9.28 * n_v)) * r.x + r.y;
  vec2 ab = vec2(-1.04, 1.04) * a004 + r.zw;
  float occ = hasOcc ? mix(1.0, texture(occMap, on(occPlace, secondOcc)).r, occlusion) : 1.0;
  vec3 sum = (albedo * surround(n, 1.0) + (f0 * ab.x + ab.y) * surround(reflect(-v, n), rough)) * occ;
  if (light.a > 0.0) {
    vec3 l = normalize(lightAt - (lightKind == 0 ? lightTo : at));
    float on_ = lightKind == 2 ? smoothstep(cone - 0.02, cone + 0.04, dot(-l, normalize(lightTo - lightAt))) : 1.0;
    sum += lit(n, v, l, albedo, f0, rough) * light.rgb * light.a * on_;
  }
  if (fill.a > 0.0) sum += lit(n, v, normalize(fillAt - at), albedo, f0, max(rough, 0.3)) * fill.rgb * fill.a;
  if (rim.a > 0.0) sum += rim.rgb * rim.a * pow(1.0 - n_v, 3.0) * 1.5;
  vec3 glow = emissive;
  if (has.w) glow *= texture(emissiveMap, on(emissivePlace, second.w)).rgb;
  o = vec4(srgb(neutral((sum + glow) * exposure)), 1.0) * alpha;
}`;

interface Card {
  gl: GL;
  canvas: OffscreenCanvas;
  program: WebGLProgram;
  u: (name: string) => WebGLUniformLocation | null;
  plain: WebGLTexture;
}
let card: Card | null | undefined;
const cardNow = (): Card | null => {
  if (card && card.gl.isContextLost()) {
    // The card went away: the models go on it again.
    for (const m of models.values()) if (m !== 'loading' && 'scene' in m) m.gpu = undefined;
    card = undefined;
  }
  if (card !== undefined) return card;
  card = null;
  if (typeof OffscreenCanvas === 'undefined') return null;
  const canvas = new OffscreenCanvas(4, 4);
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, depth: true, preserveDrawingBuffer: true });
  if (!gl) return null;
  const program = gl.createProgram()!;
  for (const [kind, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const s = gl.createShader(kind)!;
    gl.shaderSource(s, code);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      console.warn('[comp] 3D models off:', gl.getShaderInfoLog(s));
      return null;
    }
    gl.attachShader(program, s);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('[comp] 3D models off:', gl.getProgramInfoLog(program));
    return null;
  }
  const known = new Map<string, WebGLUniformLocation | null>();
  const plain = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, plain);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
  card = {
    gl,
    canvas,
    program,
    plain,
    u: (name) => {
      if (!known.has(name)) known.set(name, gl.getUniformLocation(program, name));
      return known.get(name)!;
    },
  };
  return card;
};
const forget = (m: Loaded) => {
  const g = m.gpu;
  if (!g || g.gl.isContextLost()) return;
  g.meshes.flat().forEach((p) => g.gl.deleteVertexArray(p.vao));
  g.buffers.forEach((b) => g.gl.deleteBuffer(b));
  g.textures.forEach((t) => g.gl.deleteTexture(t));
  g.gl.deleteTexture(g.bones);
  m.gpu = undefined;
};

/** The model's shapes on the card, once. */
const onCard = ({ gl }: Card, m: Loaded) => {
  if (m.gpu?.gl === gl) return m.gpu;
  const buffers: WebGLBuffer[] = [];
  const buffer = () => {
    const b = gl.createBuffer()!;
    buffers.push(b);
    return b;
  };
  const put = (p: GlbPrimitive) => {
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const list = (at: number, data: Float32Array | Uint16Array | undefined, size: number) => {
      if (!data) {
        gl.disableVertexAttribArray(at);
        return;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer());
      gl.bufferData(gl.ARRAY_BUFFER, data as BufferSource, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, data instanceof Uint16Array ? gl.UNSIGNED_SHORT : gl.FLOAT, false, 0, 0);
    };
    list(0, p.position, 3);
    list(1, p.normal, 3);
    list(2, p.uv0, 2);
    list(3, p.uv1, 2);
    list(4, p.color, 4);
    list(5, p.joints, 4);
    list(6, p.weights, 4);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, p.indices as BufferSource, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: p.indices.length, flags: [Number(Boolean(p.color)), Number(Boolean(p.joints && p.weights))] };
  };
  m.gpu = { gl, buffers, meshes: m.scene.meshes.map((prims) => prims.map(put)), textures: new Map(), bones: gl.createTexture()! };
  return m.gpu;
};
const MOST_TEXTURE = 2048;
const textureOf = ({ gl, plain }: Card, m: Loaded, t: GlbTexture | undefined, colours: boolean) => {
  const picture = t && m.pictures[t.image];
  if (!t || !picture || !m.gpu) return plain;
  const key = `${t.image}|${colours}|${t.clampS}${t.clampT}`;
  const had = m.gpu.textures.get(key);
  if (had) return had;
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  let source: TexImageSource = picture;
  const big = Math.max(picture.width, picture.height);
  if (big > MOST_TEXTURE) {
    const small = new OffscreenCanvas(Math.max(1, Math.round((picture.width * MOST_TEXTURE) / big)), Math.max(1, Math.round((picture.height * MOST_TEXTURE) / big)));
    small.getContext('2d')!.drawImage(picture, 0, 0, small.width, small.height);
    source = small;
  }
  gl.texImage2D(gl.TEXTURE_2D, 0, colours ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, t.clampS ? gl.CLAMP_TO_EDGE : gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, t.clampT ? gl.CLAMP_TO_EDGE : gl.REPEAT);
  const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
  if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  m.gpu.textures.set(key, tex);
  return tex;
};
/** A picture's place on the mesh, as a 3×3 matrix. */
const placeOf = (t: GlbTexture | undefined) => {
  const p = t?.place;
  if (!p) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const [c, s] = [Math.cos(p.rotation), Math.sin(p.rotation)];
  return [c * p.scale[0], -s * p.scale[0], 0, s * p.scale[1], c * p.scale[1], 0, p.offset[0], p.offset[1], 1];
};
/** What turns a normal as `m` turns its surface: the matrix of its cofactors. */
const turnOf = (m: M4) => {
  const [a, b, c, d, e, f, g, h, i] = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
  const by = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g) < 0 ? -1 : 1;
  return [e * i - f * h, f * g - d * i, d * h - e * g, c * h - b * i, a * i - c * g, b * g - a * h, b * f - c * e, c * d - a * f, a * e - b * d].map((v) => v * by);
};
const determinant = (m: M4) => m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]);

export interface ModelLook {
  /** Which of its animations, by its place; -1 for none; and its moment in seconds. */
  animation: number;
  time: number;
  surroundings: Surroundings;
  exposure: number;
  light: { at: number[]; to: number[]; kind: number; cone: number; color: number[]; strength: number };
  fill?: number[];
  fillAt: number[];
  rim?: number[];
  /** Only its shape, black: a shadow. */
  shadow?: boolean;
}
interface Camera {
  pos: number[];
  r: number[];
  d: number[];
  f: number[];
  zoom: number;
}
/** How big a model `size` px on its longest side is; null until it is read. */
export const modelBox = (src: string, size: number): [number, number, number] | null => {
  const m = models.get(src);
  return m && m !== 'loading' && 'scene' in m ? (m.dims.map((d) => d * size) as [number, number, number]) : null;
};

/** Draws a model at `world` (a layer's own matrix), `size` px on its longest side, onto `ctx`. False when it cannot be yet. */
export const drawModel = (ctx: Ctx2D, src: string, world: M4, size: number, cam: Camera, scale: number, look: ModelLook): boolean => {
  const m = models.get(src);
  if (!m || m === 'loading' || !('scene' in m)) return false;
  const c = cardNow();
  if (!c) return false;
  const { gl, canvas, u } = c;
  const { width: w, height: h } = ctx.canvas;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const whole = mul(mul(world, [size, 0, 0, 0, 0, size, 0, 0, 0, 0, size, 0, 0, 0, 0, 1]), m.fit);
  const { scene } = m;
  const gpu = onCard(c, m);
  const seconds = scene.animations[look.animation]?.seconds ?? 0;
  const pose = poseOf(scene, look.animation, seconds > 0 ? ((look.time % seconds) + seconds) % seconds : 0);
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.clearDepth(1);
  gl.depthMask(true);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  gl.useProgram(c.program);
  // Depth is told apart only over the stretch the model is in.
  const middle = apply(world, 0, 0, 0);
  const grown = Math.max(Math.hypot(world[0], world[1], world[2]), Math.hypot(world[4], world[5], world[6]), Math.hypot(world[8], world[9], world[10]));
  const reach = size * grown * 2.2 + 1;
  const away = middle.reduce((s, v, k) => s + (v - cam.pos[k]) * cam.f[k], 0);
  gl.uniform2f(u('range'), Math.max(1, away - reach), Math.max(2, away + reach));
  gl.uniform3fv(u('eye'), cam.pos);
  gl.uniform3fv(u('rightAxis'), cam.r);
  gl.uniform3fv(u('downAxis'), cam.d);
  gl.uniform3fv(u('forwardAxis'), cam.f);
  gl.uniform2f(u('lens'), (2 * cam.zoom * scale) / w, (2 * cam.zoom * scale) / h);
  gl.uniform1f(u('exposure'), look.exposure);
  gl.uniform1i(u('around'), SURROUNDINGS.indexOf(look.surroundings));
  gl.uniform1i(u('lightKind'), look.light.kind);
  gl.uniform3fv(u('lightAt'), look.light.at);
  gl.uniform3fv(u('lightTo'), look.light.to);
  gl.uniform1f(u('cone'), look.light.cone);
  gl.uniform4fv(u('light'), [...look.light.color, look.light.strength]);
  gl.uniform4fv(u('fill'), look.fill ?? [0, 0, 0, 0]);
  gl.uniform3fv(u('fillAt'), look.fillAt);
  gl.uniform4fv(u('rim'), look.rim ?? [0, 0, 0, 0]);
  gl.uniform1i(u('flatShadow'), look.shadow ? 1 : 0);
  gl.uniform1i(u('bones'), 5);
  ['baseMap', 'roughMap', 'normalMap', 'emissiveMap', 'occMap'].forEach((n, k) => gl.uniform1i(u(n), k));

  const material = (g: GlbMaterial, p: GlbPrimitive) => {
    const bind = (unit: number, t: GlbTexture | undefined, colours: boolean, place: string) => {
      const tex = textureOf(c, m, t, colours);
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniformMatrix3fv(u(place), false, placeOf(t));
    };
    /** One whose picture could not be read, or that the mesh has no places for, is drawn without it. */
    const there = (t: GlbTexture | undefined) => (t && m.pictures[t.image] && (t.uv ? p.uv1 : p.uv0) ? 1 : 0);
    bind(0, g.baseTex, true, 'basePlace');
    bind(1, g.roughTex, false, 'roughPlace');
    bind(2, g.normalTex, false, 'normalPlace');
    bind(3, g.emissiveTex, true, 'emissivePlace');
    bind(4, g.occTex, false, 'occPlace');
    gl.uniform4i(u('has'), there(g.baseTex), there(g.roughTex), there(g.normalTex), there(g.emissiveTex));
    gl.uniform4i(u('second'), g.baseTex?.uv ? 1 : 0, g.roughTex?.uv ? 1 : 0, g.normalTex?.uv ? 1 : 0, g.emissiveTex?.uv ? 1 : 0);
    gl.uniform1i(u('hasOcc'), there(g.occTex));
    gl.uniform1i(u('secondOcc'), g.occTex?.uv ? 1 : 0);
    gl.uniform4fv(u('base'), g.base);
    gl.uniform3fv(u('emissive'), g.emissive);
    gl.uniform2f(u('metalRough'), g.metallic, g.roughness);
    gl.uniform1f(u('normalScale'), g.normalScale);
    gl.uniform1f(u('occlusion'), g.occlusion);
    gl.uniform1f(u('cutoff'), g.cutoff);
    gl.uniform1i(u('masked'), g.alpha === 'mask' ? 1 : 0);
    gl.uniform1i(u('blended'), g.alpha === 'blend' ? 1 : 0);
    gl.uniform1i(u('unlit'), g.unlit ? 1 : 0);
    if (g.doubleSided || look.shadow) gl.disable(gl.CULL_FACE);
    else gl.enable(gl.CULL_FACE);
  };
  const parts = drawnNodes(scene).flatMap((n) => scene.meshes[scene.nodes[n].mesh!].map((p, k) => ({ n, p, gpu: gpu.meshes[scene.nodes[n].mesh!][k], g: scene.materials[p.material] ?? scene.materials[scene.materials.length - 1] })));
  /** How far a part's middle is, for the see-through ones: the farthest first. */
  const far = ({ n }: { n: number }) => {
    const p = apply(whole, pose[n][12], pose[n][13], pose[n][14]);
    return p.reduce((s, v, k) => s + (v - cam.pos[k]) * cam.f[k], 0);
  };
  const draw = (part: (typeof parts)[number]) => {
    const skin = scene.nodes[part.n].skin;
    const boned = skin !== undefined && Boolean(part.gpu.flags[1]) && Boolean(scene.skins[skin]);
    if (boned) {
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, gpu.bones);
      const rows = scene.skins[skin!].joints.length;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 4, rows, 0, gl.RGBA, gl.FLOAT, bonesOf(scene, skin!, pose));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    gl.uniform1i(u('boned'), boned ? 1 : 0);
    gl.uniform1i(u('hasTint'), part.gpu.flags[0]);
    gl.uniformMatrix4fv(u('world'), false, whole);
    gl.uniformMatrix4fv(u('part'), false, pose[part.n]);
    gl.uniformMatrix3fv(u('turn'), false, turnOf(whole));
    material(part.g, part.p);
    // Seen in a mirror its triangles run the other way round.
    gl.frontFace(determinant(boned ? whole : mul(whole, pose[part.n])) < 0 ? gl.CW : gl.CCW);
    gl.bindVertexArray(part.gpu.vao);
    gl.drawElements(gl.TRIANGLES, part.gpu.count, gl.UNSIGNED_INT, 0);
  };
  gl.disable(gl.BLEND);
  parts.filter((p) => p.g.alpha !== 'blend').forEach(draw);
  const clear = parts.filter((p) => p.g.alpha === 'blend').sort((a, b) => far(b) - far(a));
  if (clear.length) {
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    clear.forEach(draw);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
  gl.bindVertexArray(null);
  const err = gl.getError();
  if (err !== gl.NO_ERROR) {
    console.warn(`[comp] 3D model: gl error ${err}`);
    return false;
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(canvas as CanvasImageSource, 0, 0);
  ctx.restore();
  return true;
};

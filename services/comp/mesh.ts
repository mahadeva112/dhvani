import type { AnyCanvas, Ctx2D } from './canvas.ts';
import type { M4 } from './mat.ts';
import { gpuAvailable } from './gpu.ts';

interface Camera {
  pos: number[];
  r: number[];
  d: number[];
  f: number[];
  zoom: number;
}
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

// Each exposed pixel edge becomes a wall. Merge adjacent edges into one
// instance, including the inner contours of letters and holes in masks.
export function walls(rgba: Uint8ClampedArray, w: number, h: number) {
  const edges: number[] = [];
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && rgba[4 * (y * w + x) + 3] >= 128;
  for (const vertical of [false, true]) {
    const n = vertical ? h : w;
    for (let j = 0; j <= (vertical ? w : h); j++) {
      let start = 0,
        sign = 0;
      for (let i = 0; i <= n; i++) {
        const next = vertical ? +inside(j - 1, i) - +inside(j, i) : +inside(i, j - 1) - +inside(i, j);
        if (next === sign) continue;
        if (sign) {
          if (vertical) edges.push(j, start, j, i, sign, 0);
          else edges.push(start, j, i, j, 0, sign);
          if (edges.length > 600000) return null;
        }
        sign = next;
        start = i;
      }
    }
  }
  return new Float32Array(edges);
}

const vertex = `#version 300 es
layout(location=0) in vec4 edge;
layout(location=1) in vec2 normal;
uniform mat4 world;
uniform highp sampler2D face;
uniform vec3 eye, rightAxis, downAxis, forwardAxis;
uniform vec4 box;
uniform vec2 size, lens;
uniform float depth, lighting;
uniform int mode;
out vec2 uv;
out vec3 worldPos, surfaceNormal;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  bool wall = mode == 2;
  vec2 p = wall ? mix(edge.xy, edge.zw, corner.x) / size : corner;
  uv = wall ? (clamp(p*size, min(edge.xy,edge.zw)+0.5*abs(normal.yx),
                    max(edge.xy,edge.zw)-0.5*abs(normal.yx))-normal*0.5)/size : p;
  float z = wall ? corner.y * depth : float(mode)*depth;
  vec3 v = (world * vec4(box.xy + p*box.zw, z, 1.)).xyz - eye;
  float d = dot(v, forwardAxis);
  gl_Position = vec4(lens * vec2(dot(v,rightAxis), -dot(v,downAxis)), d-2., d);
  vec3 local = wall ? vec3(normal,0.) : vec3(0.,0.,mode==0 ? -1. : 1.);
  if (wall) {
    vec2 q = p;
    vec2 dx = vec2(1.5 / size.x,0.);
    vec2 dy = vec2(0.,1.5 / size.y);
    vec2 gradient = vec2(textureLod(face,q-dx,0.).a-textureLod(face,q+dx,0.).a,
                         textureLod(face,q-dy,0.).a-textureLod(face,q+dy,0.).a);
    if (dot(gradient,normal)>0.1) local.xy = normalize(gradient);
  }
  surfaceNormal = normalize(transpose(inverse(mat3(world))) * local);
  worldPos = v + eye;
}`;
const fragment = `#version 300 es
precision highp float;
uniform highp sampler2D face;
in vec2 uv;
in vec3 worldPos, surfaceNormal;
uniform vec3 eye, sourcePos, target;
uniform float lighting, gloss, cone;
uniform highp int mode, lightKind;
uniform vec4 finish;
uniform mat4 world;
uniform vec4 box;
uniform highp sampler2D occluder;
uniform mat4 casterInverse;
uniform vec4 casterBox;
uniform float shadowStrength;
float maskAt(vec2 p) {
  if (any(lessThan(p,vec2(0.))) || any(greaterThan(p,vec2(1.)))) return 0.;
  return texture(face,p).a;
}
float visibility(vec3 L) {
  if (shadowStrength <= 0.) return 1.;
  vec3 origin = (casterInverse * vec4(worldPos,1.)).xyz;
  vec3 ray = mat3(casterInverse)*L;
  if (abs(ray.z)<0.00001) return 1.;
  float t = -origin.z/ray.z;
  if (t<=0.01 || (lightKind!=0 && t>length(sourcePos-worldPos))) return 1.;
  vec2 q = (origin.xy+t*ray.xy-casterBox.xy)/casterBox.zw;
  if (any(lessThan(q,vec2(0.))) || any(greaterThan(q,vec2(1.)))) return 1.;
  return 1.-shadowStrength*texture(occluder,q).a;
}

out vec4 color;
void main() {
  color = texture(face, uv);
  if (color.a < 0.002) discard;
  if (mode == 2 && color.a >= 0.5) color /= color.a;
  vec3 L = lightKind == 0 ? normalize(vec3(-0.45,-0.65,-1.)) : normalize(sourcePos-worldPos);
  vec3 V = normalize(eye-worldPos);
  float beam = lightKind == 2 ? smoothstep(cone, mix(cone,1.,0.35), dot(-L,normalize(target-sourcePos))) : 1.;
  vec3 N = surfaceNormal;
  if (mode!=2 && finish.x>0.) {
    vec2 px = finish.x/box.zw;
    vec2 slope = vec2(0.);
    for (int k=1;k<=4;k++) {
      vec2 du = vec2(px.x*float(k)*0.25,0.);
      vec2 dv = vec2(0.,px.y*float(k)*0.25);
      slope += vec2(maskAt(uv-du)-maskAt(uv+du),maskAt(uv-dv)-maskAt(uv+dv));
    }
    N = normalize(N + transpose(inverse(mat3(world)))*vec3(slope*0.31,0.));
  }
  float diffuse = max(0., dot(N,L));
  float rough = finish.z;
  float exponent = finish.y+finish.w+finish.x>0. ? mix(180.,4.,rough) : 32.;
  float highlight = diffuse > 0. ? pow(max(0.,dot(N, normalize(L+V))),exponent) : 0.;
  float shade = mix(mode == 2 ? 0.65 : 1., 0.32 + 0.82*diffuse*beam, lighting);
  vec3 albedo = color.rgb / color.a;
  vec3 R = reflect(-V,N);
  float band = smoothstep(0.01,0.17+rough*0.3,abs(R.y+0.22));
  vec3 studio = mix(vec3(1.6,1.5,1.35),mix(vec3(.08,.10,.18),vec3(.75,.86,1.),clamp(.5-R.y,0.,1.)),band);
  float fresnel = pow(1.-clamp(dot(N,V),0.,1.),5.);
  vec3 specular = mix(vec3(1.),albedo,finish.y);
  vec3 result = albedo*shade*(1.-finish.y*.65)+specular*lighting*gloss*highlight*beam;
  result += studio*specular*(finish.w+finish.y*.65)*(1.-rough*.5)*(.65+.35*fresnel);
  color.rgb = color.a*clamp(result*visibility(L),0.,1.);
}`;

function setup() {
  const canvas = new OffscreenCanvas(1, 1);
  const gl = canvas.getContext('webgl2', { depth: true, alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl) return null;
  const program = gl.createProgram()!;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? '3D shader');
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? '3D link');
  gl.useProgram(program);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 24, 0);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 16);
  gl.vertexAttribDivisor(0, 1);
  gl.vertexAttribDivisor(1, 1);
  gl.enable(gl.DEPTH_TEST);
  const u = (name: string) => gl.getUniformLocation(program, name);
  const caster = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, caster);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.uniform1i(u('occluder'), 1);
  gl.activeTexture(gl.TEXTURE0);
  return { canvas, gl, u };
}

let geometry = new WeakMap<object, { width: number; height: number; edges: Float32Array | null }>();
export const clearGeometry = () => {
  geometry = new WeakMap();
};

let state: ReturnType<typeof setup> | undefined;

/** Render a textured plane or closed extrusion into the layer's own depth buffer. */
export function drawMesh(
  ctx: Ctx2D,
  flat: { canvas: AnyCanvas; ctx: Ctx2D },
  box: Box,
  world: M4,
  cam: Camera,
  scale: number,
  material: {
    cacheKey?: object;
    depth: number;
    light: number;
    shadow: number;
    finish: number[];
    caster?: { canvas: AnyCanvas; inverse: M4; box: Box; strength: number };
    gloss: number;
    blur: number;
    source: number[];
    target: number[];
    cone: number;
    kind: number;
  },
  batch?: { first: boolean; finish: boolean }
) {
  if (typeof OffscreenCanvas === 'undefined' || !gpuAvailable()) return false;
  try {
    if (state === undefined) state = setup();
    if (!state) return false;
    const { canvas, gl, u } = state;
    if (gl.isContextLost()) {
      state = undefined;
      return false;
    }
    const { width: w, height: h } = ctx.canvas;
    const { width, height } = flat.canvas;
    if (Math.max(width, height) > gl.getParameter(gl.MAX_TEXTURE_SIZE)) return false;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    if (gl.drawingBufferWidth !== w || gl.drawingBufferHeight !== h) return false;
    gl.viewport(0, 0, w, h);
    const { depth, light, shadow } = material;
    if (!batch || batch.first) gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform3fv(u('sourcePos'), material.source);
    gl.uniform3fv(u('target'), material.target);
    gl.uniform1i(u('lightKind'), material.kind);
    gl.uniform1f(u('cone'), material.cone);
    gl.uniform1f(u('gloss'), material.gloss);
    gl.uniform4fv(u('finish'), material.finish);
    const caster = material.caster;
    gl.uniform1f(u('shadowStrength'), caster?.strength ?? 0);
    if (caster) {
      const b = caster.box;
      gl.uniformMatrix4fv(u('casterInverse'), false, caster.inverse);
      gl.uniform4f(u('casterBox'), b.x, b.y, b.w, b.h);
      gl.activeTexture(gl.TEXTURE1);
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, caster.canvas);
      } finally {
        gl.activeTexture(gl.TEXTURE0);
      }
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, flat.canvas);
    gl.uniformMatrix4fv(u('world'), false, world);
    gl.uniform3fv(u('eye'), cam.pos);
    gl.uniform3fv(u('rightAxis'), cam.r);
    gl.uniform3fv(u('downAxis'), cam.d);
    gl.uniform3fv(u('forwardAxis'), cam.f);
    gl.uniform2f(u('lens'), (2 * cam.zoom * scale) / w, (2 * cam.zoom * scale) / h);
    gl.uniform4f(u('box'), box.x, box.y, box.w, box.h);
    gl.uniform2f(u('size'), width, height);
    gl.uniform1f(u('lighting'), light);
    gl.uniform1f(u('depth'), depth);
    gl.uniform1i(u('mode'), 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (depth > 0 && width * height <= 16000000) {
      const key = batch ? undefined : material.cacheKey;
      const saved = key && geometry.get(key);
      const hit = saved?.width === width && saved.height === height;
      const edges = hit ? saved.edges : walls(flat.ctx.getImageData(0, 0, width, height).data, width, height);
      if (key && !hit) geometry.set(key, { width, height, edges });
      if (edges?.length) {
        gl.uniform1i(u('mode'), 1);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.uniform1i(u('mode'), 2);
        gl.bufferData(gl.ARRAY_BUFFER, edges, gl.STREAM_DRAW);
        gl.enableVertexAttribArray(0);
        gl.enableVertexAttribArray(1);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, edges.length / 6);
        gl.disableVertexAttribArray(0);
        gl.disableVertexAttribArray(1);
      }
    }
    if (gl.getError() !== gl.NO_ERROR || gl.isContextLost()) return false;
    if (batch && !batch.finish) return true;
    ctx.save();
    if (material.blur > 0.05) ctx.filter = 'blur(' + material.blur + 'px)';
    if (shadow > 0) {
      ctx.shadowColor = 'rgba(0,0,0,' + shadow + ')';
      ctx.shadowBlur = 10 * scale;
      const dx = material.target[0] - material.source[0];
      const dy = material.target[1] - material.source[1];
      const dz = Math.max(1, Math.abs(material.target[2] - material.source[2]));
      const denominator = Math.max(dz, Math.hypot(dx, dy) / 2);
      const reach = (18 + depth) * scale;
      ctx.shadowOffsetX = reach * (material.kind ? dx / denominator : 0.45);
      ctx.shadowOffsetY = reach * (material.kind ? dy / denominator : 0.65);
    }
    ctx.drawImage(canvas, 0, 0);
    ctx.restore();
    return true;
  } catch (error) {
    console.warn('3D layer fallback', error);
    state = null;
    return false;
  }
}

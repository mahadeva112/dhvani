import type { AnyCanvas, Ctx2D } from './canvas.ts';
import type { M4 } from './mat.ts';
import { gpuAvailable } from './gpu.ts';
import { LIT_GLSL, SURROUND_GLSL } from './light.ts';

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

/**
 * How deep each pixel is inside the letters, in sheet pixels: what a round or
 * straight-cut edge is shaped from. Two passes carry the nearest outside pixel
 * along (dead reckoning); its own cover moves the edge by the part of a pixel.
 */
export function edgeDistance(rgba: Uint8ClampedArray, w: number, h: number): Float32Array {
  const d = new Float32Array(w * h);
  const from = new Int32Array(w * h).fill(-1);
  for (let i = 0; i < d.length; i++) {
    if (rgba[4 * i + 3] < 128) from[i] = i;
    else d[i] = 1e6;
  }
  const relax = (i: number, x: number, y: number, k: number) => {
    const f = from[k];
    if (f < 0) return;
    const fx = f % w;
    const dx = x - fx;
    const dy = y - (f - fx) / w;
    const far = Math.sqrt(dx * dx + dy * dy) - 0.5 + rgba[4 * f + 3] / 255;
    if (far < d[i]) {
      d[i] = far;
      from[i] = f;
    }
  };
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      if (from[i] === i) continue;
      if (x) relax(i, x, y, i - 1);
      if (y) {
        relax(i, x, y, i - w);
        if (x) relax(i, x, y, i - w - 1);
        if (x < w - 1) relax(i, x, y, i - w + 1);
      }
    }
  for (let y = h - 1, i = w * h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--, i--) {
      if (from[i] === i) continue;
      if (x < w - 1) relax(i, x, y, i + 1);
      if (y < h - 1) {
        relax(i, x, y, i + w);
        if (x < w - 1) relax(i, x, y, i + w + 1);
        if (x) relax(i, x, y, i + w - 1);
      }
    }
  return d;
}

/** `src` softened by a box `r` pixels to each side, three times over: as good as a round blur, whatever its width. */
export function softened(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const reach = Math.max(0, Math.round(r));
  if (!reach) return src.slice();
  let from = src.slice();
  let to = new Float32Array(src.length);
  const run = (count: number, length: number, step: number, line: number) => {
    const n = 2 * reach + 1;
    for (let j = 0; j < count; j++) {
      const at = j * line;
      let sum = 0;
      for (let i = -reach; i <= reach; i++) sum += from[at + Math.min(length - 1, Math.max(0, i)) * step];
      for (let i = 0; i < length; i++) {
        to[at + i * step] = sum / n;
        sum += from[at + Math.min(length - 1, i + reach + 1) * step] - from[at + Math.max(0, i - reach) * step];
      }
    }
    [from, to] = [to, from];
  };
  for (let k = 0; k < 3; k++) {
    run(h, w, 1, w);
    run(w, h, w, 1);
  }
  return from;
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
uniform highp int mode, around;
uniform highp sampler2D field;
uniform vec2 fieldStep;
out vec2 uv;
out vec3 worldPos, surfaceNormal, localPos;
out vec2 outward;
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
    if (around >= 0) {
      // From the softened letters: the pixel steps of the outline do not show as ribs on the side.
      gradient = vec2(textureLod(field,q-vec2(fieldStep.x,0.),0.).g-textureLod(field,q+vec2(fieldStep.x,0.),0.).g,
                      textureLod(field,q-vec2(0.,fieldStep.y),0.).g-textureLod(field,q+vec2(0.,fieldStep.y),0.).g)*4.;
      if (length(gradient)>0.01) local.xy = normalize(gradient);
    } else if (dot(gradient,normal)>0.1) local.xy = normalize(gradient);
  }
  outward = wall ? local.xy : vec2(0.);
  surfaceNormal = normalize(transpose(inverse(mat3(world))) * local);
  worldPos = v + eye;
  localPos = vec3(box.xy + p*box.zw, z);
}`;
const fragment = `#version 300 es
precision highp float;
uniform highp sampler2D face;
in vec2 uv;
in vec3 worldPos, surfaceNormal, localPos;
in vec2 outward;
uniform vec3 eye, sourcePos, target;
uniform vec3 lightTint;
uniform vec4 side;
uniform bool aimed;
uniform float lighting, gloss, cone;
uniform highp int mode, lightKind, around;
uniform float depth, wideReach;
uniform vec4 finish;
uniform mat4 world;
uniform vec4 box;
uniform highp sampler2D occluder;
uniform mat4 casterInverse;
uniform vec4 casterBox;
uniform float shadowStrength;
uniform highp sampler2D field;
uniform highp int cut, surface;
uniform vec2 fieldStep;
uniform float surfaceScale;
uniform vec4 fillTint, rimTint, flatColor;
uniform vec3 fillPos;
uniform vec2 mirror;
uniform float fieldUnit, fade;
uniform bool depthOnly;
float hash(vec3 p) {
  p = fract(p*vec3(.1031,.1030,.0973));
  p += dot(p,p.yxz+33.33);
  return fract((p.x+p.y)*p.z);
}
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
}
float fbm(vec3 p) {
  float v = 0., a = .5;
  for (int k=0;k<4;k++) { v += a*noise(p); p = p*2.03+17.1; a *= .5; }
  return v;
}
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
// The same for a lamp with a size: the shadow is sharp by the thing that throws it and softer the further off it falls.
float softVisibility(vec3 L) {
  if (shadowStrength <= 0.) return 1.;
  vec3 a = normalize(abs(L.y)<.9 ? cross(L,vec3(0.,1.,0.)) : cross(L,vec3(1.,0.,0.))), b = cross(L,a);
  float sum = 0., turn = 6.2832*hash(vec3(gl_FragCoord.xy,3.));
  for (int k=0;k<12;k++) {
    float r = sqrt((float(k)+.5)/12.)*.09, t = turn+2.39996*float(k);
    sum += visibility(normalize(L+(a*cos(t)+b*sin(t))*r));
  }
  return sum/12.;
}
${LIT_GLSL}
${SURROUND_GLSL}
// What is all round, seen from this point of the letters: a room, not a far sky, so lamps slide over a flat face.
vec3 roomAt(vec3 d, vec3 at, vec3 seen, float rough) {
  return surround(normalize(d+(at-target)/(.42*length(seen-target))),rough);
}

out vec4 color;
void main() {
  color = texture(face, uv);
  if (color.a < 0.002) discard;
  if (flatColor.a > 0.) { color = vec4(flatColor.rgb*color.a, color.a); return; }
  if (depthOnly && color.a < .5*fade) discard;
  // A fading letter's sides are as faint as its face, not solid and not twice as faint.
  if (mode == 2 && around >= 0 && color.a > 0.) color *= fade/color.a;
  else if (mode == 2 && color.a >= 0.5) color /= color.a;
  if (mode == 2 && side.a > 0.) color.rgb = side.rgb * color.a;
  // A mirror picture is lit as the thing itself is, seen from under the floor.
  vec3 worldPos_ = worldPos, eye_ = eye;
  if (mirror.x > 0.) { worldPos_.y = 2.*mirror.y-worldPos_.y; eye_.y = 2.*mirror.y-eye_.y; }
  vec3 L = lightKind == 0 ? (aimed ? normalize(sourcePos-target) : normalize(vec3(-0.45,-0.65,-1.))) : normalize(sourcePos-worldPos_);
  vec3 V = normalize(eye_-worldPos_);
  float beam = lightKind == 2 ? smoothstep(cone, mix(cone,1.,0.35), dot(-L,normalize(target-sourcePos))) : 1.;
  vec3 N = surfaceNormal;
  if (mode!=2 && cut>0 && finish.x>0.) {
    // The edge's own shape: how deep this point is inside the letter, and which way is out.
    float deep = texture(field,uv).r*fieldUnit;
    vec2 inward = vec2(texture(field,uv+vec2(fieldStep.x,0.)).r-texture(field,uv-vec2(fieldStep.x,0.)).r,
                       texture(field,uv+vec2(0.,fieldStep.y)).r-texture(field,uv-vec2(0.,fieldStep.y)).r)*fieldUnit;
    float at = clamp(deep/finish.x,0.,1.);
    if (at<1. && length(inward)>0.0001) {
      float lean = cut==1 ? 1.-at : .72*(1.-smoothstep(.9,1.,at));
      // Where two edges meet in the middle of a thin stroke the slope turns over softly, not along a line of pixel steps.
      if (around >= 0) lean *= smoothstep(.05,.95,length(inward)/(3.*box.z/float(textureSize(field,0).x)));
      vec3 local = vec3(-normalize(inward)*lean, (mode==0 ? -1. : 1.)*sqrt(max(.02,1.-lean*lean)));
      N = normalize(transpose(inverse(mat3(world)))*local);
    }
  } else if (mode!=2 && finish.x>0.) {
    vec2 px = finish.x/box.zw;
    vec2 slope = vec2(0.);
    for (int k=1;k<=4;k++) {
      vec2 du = vec2(px.x*float(k)*0.25,0.);
      vec2 dv = vec2(0.,px.y*float(k)*0.25);
      slope += vec2(maskAt(uv-du)-maskAt(uv+du),maskAt(uv-dv)-maskAt(uv+dv));
    }
    N = normalize(N + transpose(inverse(mat3(world)))*vec3(slope*0.31,0.));
  }
  if (mirror.x > 0.) N.y = -N.y;
  vec3 albedo = color.rgb / color.a;
  float rough = finish.z;
  float through = 1.;
  vec3 q = localPos/(120.*max(.05,surfaceScale));
  if (surface==1) {
    float streak = noise(vec3(localPos.x*.012,localPos.y*.9,localPos.z*.9)/max(.05,surfaceScale))*.6+noise(vec3(localPos.x*.05,localPos.y*2.3,localPos.z*2.3)/max(.05,surfaceScale))*.4;
    albedo *= .82+.36*streak;
    N = normalize(N+vec3(0.,(streak-.5)*.5,0.));
  } else if (surface==2) {
    float ring = length(vec2(q.y*1.3+.35*fbm(q*vec3(.8,2.,2.)),q.z*1.3+.9))*8.+.6*fbm(q*vec3(.6,5.,5.));
    float grain = noise(vec3(q.x*3.,q.y*70.,q.z*70.));
    float band = smoothstep(.0,.75,fract(ring))*(1.-smoothstep(.8,1.,fract(ring)));
    albedo *= mix(vec3(.5,.42,.36),vec3(1.12),band)*(.84+.3*grain);
  } else if (surface==3) {
    float vein = pow(1.-abs(sin((q.x*1.1+q.y*.8+q.z)*2.1+6.*fbm(q*1.4))),7.)+.45*pow(1.-abs(sin((q.x-q.y*1.4)*3.7+7.*fbm(q*2.6+9.))),14.);
    float light = dot(albedo,vec3(.3,.6,.1));
    albedo = mix(albedo*(.9+.18*fbm(q*3.)),light>.4 ? albedo*vec3(.42,.43,.47) : vec3(.86,.8,.68),clamp(vein,0.,1.));
  } else if (surface==4) {
    float n = fbm(q*7.);
    vec3 bump = vec3(fbm(q*7.+vec3(.08,0.,0.)),fbm(q*7.+vec3(0.,.08,0.)),fbm(q*7.+vec3(0.,0.,.08)))-n;
    N = normalize(N-bump*4.5);
    albedo *= .55+.85*n+.18*(hash(floor(localPos*.7))-.5);
  } else if (surface==6) {
    vec3 cell = floor(localPos/(4.5*max(.05,surfaceScale)));
    vec3 lean = vec3(hash(cell),hash(cell+7.3),hash(cell+19.1))-.5;
    N = normalize(N+lean*1.1);
    albedo *= .55+.8*hash(cell+3.7);
  }
  if (around >= 0) {
    // Lit as the thing it is: metal, paint, stone or glass in its surroundings, in light sums, then brought onto the screen.
    vec3 paint = linear_(albedo);
    float metal = finish.y, coat = finish.w;
    if (metal > .5) {
      // No metal is perfectly even: long, slow unevenness is what bends the lamps in it.
      N = normalize(N+(vec3(noise(localPos*.011),noise(localPos*.011+31.),noise(localPos*.011+57.))-.5)*.055);
      rough = clamp(rough+(fbm(localPos*.02)-.5)*.12,.04,1.);
    }
    rough = clamp(rough*(1.-.35*gloss),.045,1.);
    // Where the surface turns within a pixel it shows many lamps at once: their blend, not one of them by chance.
    vec3 nx = dFdx(N), ny = dFdy(N);
    rough = clamp(sqrt(rough*rough+min(.3,.6*(dot(nx,nx)+dot(ny,ny)))),.045,1.);
    float n_v = max(dot(N,V),1e-3);
    // Corners take less light: deep down a side, and between strokes that stand close.
    float open = 1.;
    if (mode==2) {
      float close = texture(field,uv+outward*wideReach/box.zw).b;
      float down = depth>0. ? clamp(localPos.z/depth,0.,1.) : 0.;
      open = (1.-.8*smoothstep(.08,.75,close)*(.3+.7*down))*(1.-.35*down);
    }
    vec3 f0 = mix(vec3(.04),paint,metal), body = paint*(1.-metal);
    vec2 back = mirrored(rough,n_v);
    float lampRough = max(rough,.12);
    float lit_ = softVisibility(L);
    vec3 R_ = reflect(-V,N);
    vec3 seen = roomAt(R_,worldPos_,eye_,rough);
    // Metal sees itself in its dark parts: gold goes to amber there, copper to red, never to grey.
    vec3 deep = mix(vec3(1.),mix(paint/max(.001,max(paint.r,max(paint.g,paint.b))),vec3(1.),smoothstep(0.,1.1,dot(seen,vec3(.33)))),metal*.6);
    vec3 sum = body*roomAt(N,worldPos_,eye_,1.)*.6*open+(f0*back.x+back.y)*seen*deep*mix(open,1.,.25);
    // A clear coat over paint or stone, as strong as Reflection says.
    if (coat > 0. && metal < .99) sum += (1.-metal)*coat*(.05+.95*pow(1.-n_v,5.))*1.4*roomAt(R_,worldPos_,eye_,.08)*open;
    sum += lit(N,V,L,body*.6,f0,lampRough)*linear_(lightTint)*lighting*beam*lit_*(.7+.9*gloss)*mix(1.,open,.5);
    if (fillTint.a>0.) sum += lit(N,V,normalize(fillPos-worldPos_),body*.75,f0,max(lampRough,.3))*linear_(fillTint.rgb)*fillTint.a*1.3*open;
    if (rimTint.a>0.) sum += linear_(rimTint.rgb)*rimTint.a*pow(1.-n_v,3.)*1.6;
    if (surface==5) {
      // Glass: the video through it, the room in it, bright where it bends away.
      float f = .05+.95*pow(1.-n_v,4.);
      vec3 inside = roomAt(refract(-V,N,.72),worldPos_,eye_,.1);
      vec3 shine = roomAt(R_,worldPos_,eye_,.05)*(.1+1.1*f)+lit(N,V,L,vec3(0.),vec3(.06),.1)*linear_(lightTint)*lighting*beam;
      sum = shine+paint*(inside*.32+.05)+(rimTint.a>0. ? linear_(rimTint.rgb)*rimTint.a*pow(1.-n_v,3.)*1.4 : vec3(0.));
      through = clamp(.16+.75*f+dot(shine,vec3(.5)),0.,1.);
    }
    vec3 shown = srgb(neutral(sum*1.12));
    // Half a step of noise: slow shades do not break into bands.
    shown += (hash(vec3(gl_FragCoord.xy,1.))-.5)/255.;
    color = vec4(clamp(shown,0.,1.),1.)*color.a*through;
    return;
  }
  float diffuse = max(0., dot(N,L));
  float exponent = finish.y+finish.w+finish.x>0. ? mix(180.,4.,rough) : 32.;
  float highlight = diffuse > 0. ? pow(max(0.,dot(N, normalize(L+V))),exponent) : 0.;
  float shade = mix(mode == 2 ? 0.65 : 1., 0.32 + 0.82*diffuse*beam, lighting);
  vec3 R = reflect(-V,N);
  float band = smoothstep(0.01,0.17+rough*0.3,abs(R.y+0.22));
  vec3 studio = mix(vec3(1.6,1.5,1.35),mix(vec3(.08,.10,.18),vec3(.75,.86,1.),clamp(.5-R.y,0.,1.)),band);
  float fresnel = pow(1.-clamp(dot(N,V),0.,1.),5.);
  vec3 specular = mix(vec3(1.),albedo,finish.y);
  // The light colours what it adds; unlit, the layer keeps its own colours.
  vec3 tint = mix(vec3(1.),lightTint,lighting);
  vec3 result = albedo*tint*shade*(1.-finish.y*.65)+specular*lightTint*lighting*gloss*highlight*beam;
  result += studio*specular*tint*(finish.w+finish.y*.65)*(1.-rough*.5)*(.65+.35*fresnel);
  result *= visibility(L);
  float facing = clamp(dot(N,V),0.,1.);
  if (fillTint.a>0.) {
    vec3 F = normalize(fillPos-worldPos_);
    result += fillTint.rgb*fillTint.a*(albedo*max(0.,dot(N,F))*.8*(1.-finish.y*.5)+specular*pow(max(0.,dot(N,normalize(F+V))),exponent)*(.25+gloss*.5));
  }
  if (rimTint.a>0.) result += rimTint.rgb*rimTint.a*pow(1.-facing,2.6)*1.3;
  if (surface==5) {
    // Glass: clear face on, bright where it bends away, tinted by its colour.
    float bend = pow(1.-facing,1.7);
    through = clamp(.24+.62*bend+dot(studio,vec3(.33))*(.12+.4*bend)+highlight*.8,0.,1.);
    result = mix(albedo*(.55+.5*diffuse),vec3(1.),.35*bend)*(.55+.6*bend)+studio*(.12+.55*bend)+vec3(highlight)*lightTint+(result-albedo*shade)*.12;
  }
  color = vec4(clamp(result,0.,1.),1.)*color.a*through;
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
  gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const u = (name: string) => gl.getUniformLocation(program, name);
  const caster = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, caster);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.uniform1i(u('occluder'), 1);
  const field = gl.createTexture();
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, field);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, 1, 1, 0, gl.RED, gl.FLOAT, new Float32Array(1));
  gl.uniform1i(u('field'), 2);
  gl.activeTexture(gl.TEXTURE0);
  return { canvas, gl, u, plainField: field };
}

/**
 * The same for letters that fade in: known by their outline, however faint
 * they are. `fresh` when it was not seen before, or only much fainter: it is
 * then measured (again), as solid as `solidOf` makes it.
 */
const outlines = new Map<string, { cover: Uint8Array; most: number; key: object }[]>();
export const outlineKey = (pixels: Uint8ClampedArray, w: number, h: number): { key: object; fresh: boolean; most: number } | null => {
  let most = 0;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > most) most = pixels[i];
  if (most < 6) return null;
  const cover = new Uint8Array(w * h);
  for (let i = 0; i < cover.length; i++) cover[i] = Math.min(255, (pixels[4 * i + 3] * 255) / most);
  const size = `${w}x${h}`;
  const seen = outlines.get(size) ?? [];
  // A faint letter has few shades: its edge pixels may round another way.
  const near = most < 40 ? 70 : 34;
  const few = Math.max(6, cover.length * 0.0012);
  const at = seen.findIndex((x) => {
    let off = 0;
    for (let i = 0; i < cover.length; i++) if (Math.abs(cover[i] - x.cover[i]) > near && ++off > few) return false;
    return true;
  });
  const had = at >= 0 ? seen.splice(at, 1)[0] : undefined;
  const good = had && (had.most >= 200 || most < had.most * 1.6);
  const now = good ? had : { cover, most, key: {} };
  seen.push(now);
  if (seen.length > 60) seen.shift();
  outlines.delete(size);
  outlines.set(size, seen);
  if (outlines.size > 24) outlines.delete(outlines.keys().next().value!);
  return { key: now.key, fresh: !good, most };
};
/** A sheet with what is on it as solid as it can be: a fading letter has sides and edges as a whole one has. */
const solidOf = (pixels: Uint8ClampedArray, w: number, h: number, most: number): { canvas: AnyCanvas; ctx: Ctx2D } | null => {
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const all = new Uint8ClampedArray(pixels);
  for (let i = 3; i < all.length; i += 4) all[i] = (all[i] * 255) / most;
  ctx.putImageData(new ImageData(all, w, h), 0, 0);
  return { canvas, ctx };
};
let geometry = new WeakMap<object, { width: number; height: number; edges: Float32Array | null }>();
interface Field {
  width: number;
  height: number;
  field: Float32Array;
  w: number;
  h: number;
  /** For letters lit by their surroundings: depth, the letters softened, and softened wide, by pixel. */
  soft?: { px: Float32Array; reach: number };
  /** Its texture, while it is one of the last used. */
  card?: { gl: WebGL2RenderingContext; tex: WebGLTexture };
}
/** The fields whose textures are on the card, the last used at the end. */
const carded: Field[] = [];
const CARDED = 96;
const fieldTexture = (gl: WebGL2RenderingContext, room: Field): WebGLTexture => {
  const at = carded.indexOf(room);
  if (at >= 0) carded.splice(at, 1);
  if (room.card?.gl !== gl) {
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, room.w, room.h, 0, gl.RGBA, gl.FLOAT, room.soft!.px);
    room.card = { gl, tex };
  }
  carded.push(room);
  for (const old of carded.splice(0, Math.max(0, carded.length - CARDED))) {
    if (old.card?.gl === gl) gl.deleteTexture(old.card.tex);
    old.card = undefined;
  }
  return room.card!.tex;
};
/**
 * Letters drawn one by one come on a sheet each, at every frame. The same
 * letter gives the same pixels, and one object stands for them: what was
 * measured of it is found again by it.
 */
const sheets = new Map<string, object>();
const sheetKey = (pixels: Uint8ClampedArray, w: number, h: number): object => {
  const all = new Uint32Array(pixels.buffer, pixels.byteOffset, pixels.length >> 2);
  let [a, b] = [2166136261, 5381];
  for (let i = 0; i < all.length; i++) {
    a = Math.imul(a ^ all[i], 16777619);
    b = (Math.imul(b, 33) + all[i]) | 0;
  }
  const name = `${w}x${h}:${a}:${b}`;
  const key = sheets.get(name) ?? {};
  sheets.delete(name);
  sheets.set(name, key);
  if (sheets.size > 400) sheets.delete(sheets.keys().next().value!);
  return key;
};
let fields = new WeakMap<object, Field>();
/** The letters' depth map for a shaped edge, on a smaller sheet when theirs is big: the edge is smooth, it needs no more. */
const fieldOf = (flat: { canvas: AnyCanvas }, key: object | undefined, reach?: number): Field | null => {
  const { width, height } = flat.canvas;
  const saved = key && fields.get(key);
  if (saved?.width === width && saved.height === height && (reach === undefined ? !saved.soft : saved.soft?.reach === reach)) return saved;
  const share = Math.min(1, Math.sqrt((reach === undefined ? 700000 : 1000000) / (width * height)));
  const w = Math.max(1, Math.round(width * share));
  const h = Math.max(1, Math.round(height * share));
  const small = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  if (!small) return null;
  small.drawImage(flat.canvas as CanvasImageSource, 0, 0, w, h);
  const rgba = small.getImageData(0, 0, w, h).data;
  const made: Field = { width, height, field: edgeDistance(rgba, w, h), w, h };
  if (reach !== undefined) {
    const cover = new Float32Array(w * h);
    for (let i = 0; i < cover.length; i++) cover[i] = rgba[4 * i + 3] / 255;
    const depth = softened(made.field, w, h, 2);
    const near = softened(cover, w, h, 2);
    const wide = softened(cover, w, h, Math.min(160, (reach * w) / width / 2));
    const px = new Float32Array(w * h * 4);
    for (let i = 0; i < cover.length; i++) {
      px[4 * i] = depth[i];
      px[4 * i + 1] = near[i];
      px[4 * i + 2] = wide[i];
      px[4 * i + 3] = 1;
    }
    made.soft = { px, reach };
  }
  if (key) fields.set(key, made);
  return made;
};
export const clearGeometry = () => {
  sheets.clear();
  outlines.clear();
  fields = new WeakMap();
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
    /** A directional light with a place of its own: it shines from there to the layer. */
    aimed?: boolean;
    lightColor?: number[];
    /** The extrusion's colour, when not the face's. */
    side?: number[];
    /** The face's edge: 0 the soft shading, 1 round, 2 a straight cut. */
    cut?: number;
    /** What it is made of, by its place in SURFACES, and the pattern's size. */
    surface?: number;
    surfaceScale?: number;
    /** Colour and strength of the second light and of the edge light. */
    fill?: number[];
    fillAt?: number[];
    rim?: number[];
    /** One flat colour and no light: a shadow. */
    flat?: number[];
    /** Its mirror picture in a floor at this height. */
    mirrorAt?: number;
    /** What is all round it, by its number in the shader (light.ts aroundOf); unset: the simple light of older titles. */
    around?: number;
    /** Drawn this many times as big and brought down again: fine lamps in fine edges do not crawl. */
    fine?: number;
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
    const { width: seenW, height: seenH } = ctx.canvas;
    const fine = material.fine && Math.max(seenW, seenH) * material.fine <= Math.min(8192, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)) ? material.fine : 1;
    const [w, h] = [seenW * fine, seenH * fine];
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
    gl.uniform1i(u('aimed'), material.aimed ? 1 : 0);
    gl.uniform3fv(u('lightTint'), material.lightColor ?? [1, 1, 1]);
    gl.uniform4fv(u('side'), material.side ? [...material.side, 1] : [0, 0, 0, 0]);
    gl.uniform1i(u('surface'), material.surface ?? 0);
    gl.uniform1f(u('surfaceScale'), material.surfaceScale ?? 1);
    gl.uniform4fv(u('fillTint'), material.fill ?? [0, 0, 0, 0]);
    gl.uniform3fv(u('fillPos'), material.fillAt ?? [0, 0, 0]);
    gl.uniform4fv(u('rimTint'), material.rim ?? [0, 0, 0, 0]);
    gl.uniform4fv(u('flatColor'), material.flat ?? [0, 0, 0, 0]);
    gl.uniform2f(u('mirror'), material.mirrorAt === undefined ? 0 : 1, material.mirrorAt ?? 0);
    const solid = depth > 0 && width * height <= 16000000;
    const pixels = batch && solid ? flat.ctx.getImageData(0, 0, width, height).data : undefined;
    const around = material.around !== undefined && !material.flat ? material.around : -1;
    const known = pixels && material.around !== undefined ? outlineKey(pixels, width, height) : null;
    const key = known ? known.key : pixels ? sheetKey(pixels, width, height) : batch ? undefined : material.cacheKey;
    /** What the sides and the edges are measured from. */
    const whole = (known?.fresh && known.most < 250 && solidOf(pixels!, width, height, known.most)) || flat;
    gl.uniform1i(u('around'), around);
    const unitOf = width / box.w;
    // Letters in surroundings: their depth map also carries the outline softened, for the sides and the corners.
    const wide = Math.max(6, Math.min(160, depth * 0.45));
    gl.uniform1f(u('wideReach'), wide);
    const room = around >= 0 && (depth > 0 || material.finish[0] > 0) ? fieldOf(whole, key, Math.max(1, Math.round(wide * unitOf))) : null;
    if (room?.soft) {
      // It stays on the card from frame to frame, for as long as the letters do.
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, fieldTexture(gl, room));
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1f(u('fieldUnit'), box.w / room.w);
      gl.uniform2f(u('fieldStep'), 1.5 / room.w, 1.5 / room.h);
    }
    const shaped = around < 0 && material.cut && !material.flat && material.finish[0] > 0 ? fieldOf(flat, key) : null;
    gl.uniform1i(u('cut'), shaped ? material.cut! : room ? material.cut || 1 : 0);
    if (!room) gl.uniform1f(u('fieldUnit'), 1);
    if (shaped) {
      // Its depths in layer pixels, as the bevel's width is.
      const unit = box.w / shaped.w;
      const depths = unit === 1 ? shaped.field : shaped.field.map((d) => d * unit);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, state.plainField);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, shaped.w, shaped.h, 0, gl.RED, gl.FLOAT, depths);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform2f(u('fieldStep'), 1.5 / shaped.w, 1.5 / shaped.h);
    }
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
    gl.uniform2f(u('lens'), (2 * cam.zoom * scale) / seenW, (2 * cam.zoom * scale) / seenH);
    gl.uniform4f(u('box'), box.x, box.y, box.w, box.h);
    gl.uniform2f(u('size'), width, height);
    gl.uniform1f(u('lighting'), light);
    gl.uniform1f(u('depth'), depth);
    // Glass shows only its nearest surface: its back, sides and front added up would turn it milky.
    if (material.surface === 5) gl.disable(gl.BLEND);
    let sides = 0;
    if (solid) {
      const saved = key && geometry.get(key);
      const hit = saved?.width === width && saved.height === height;
      const edges = hit ? saved.edges : walls(whole === flat && pixels ? pixels : whole.ctx.getImageData(0, 0, width, height).data, width, height);
      if (key && !hit) geometry.set(key, { width, height, edges });
      if (edges?.length) {
        gl.bufferData(gl.ARRAY_BUFFER, edges, gl.STREAM_DRAW);
        sides = edges.length / 6;
      }
    }
    const surfaces = () => {
      // The sides first and the faces over them: a face's soft edge then lies on its own side, not on a gap.
      if (sides) {
        gl.uniform1i(u('mode'), 2);
        gl.enableVertexAttribArray(0);
        gl.enableVertexAttribArray(1);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sides);
        gl.disableVertexAttribArray(0);
        gl.disableVertexAttribArray(1);
        gl.uniform1i(u('mode'), 1);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.uniform1i(u('mode'), 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    const fading = around >= 0 && known !== null && known.most < 250;
    gl.uniform1f(u('fade'), fading ? known.most / 255 : 1);
    if (fading) {
      // See-through as one thing: what is nearest is found first, and only that is drawn.
      gl.uniform1i(u('depthOnly'), 1);
      gl.colorMask(false, false, false, false);
      surfaces();
      gl.colorMask(true, true, true, true);
    }
    gl.uniform1i(u('depthOnly'), 0);
    surfaces();
    gl.enable(gl.BLEND);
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
      ctx.shadowOffsetX = reach * (material.kind || material.aimed ? dx / denominator : 0.45);
      ctx.shadowOffsetY = reach * (material.kind || material.aimed ? dy / denominator : 0.65);
    }
    if (fine > 1) ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, seenW, seenH);
    ctx.restore();
    return true;
  } catch (error) {
    console.warn('3D layer fallback', error);
    state = null;
    return false;
  }
}

import type { CubeLut } from './colourTools.ts';
import type { GradeStep, Part } from './colourGraph.ts';
import { windowAt, type GradeWindow } from './videoLooks.ts';
import { NoiseGl, type NoiseNow } from './noiseGl.ts';
import { windowMask } from '../server/lib/clipFx.js';

/*
 * A picture through a look's steps (services/colourGraph.ts) on the graphics
 * card, for the preview: the same tables the MP4 runs, read in tetrahedra as
 * ffmpeg reads them, and the same window masks. An SVG filter can only come
 * near a table. One for the whole page: each picture is drawn and copied out
 * at once, so any number of clips need no more than this.
 */

/** One look at a moment: its steps, and the seconds since it started (a window that follows something is on that clock). */
export interface GradePass {
  steps: GradeStep[];
  t: number;
}
/** Where the picture is in the frame, whose shares a window is in: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Place = [a: number, b: number, c: number, d: number, e: number, f: number];
export const WHOLE: Place = [1, 0, 0, 1, 0, 0];

const VERTEX = `#version 300 es
out vec2 uv; uniform float flip;
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); uv=vec2(p.x,mix(p.y,1.0-p.y,flip)); gl_Position=vec4(p*2.0-1.0,0.0,1.0); }`;

const FRAGMENT = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 uv; out vec4 colour;
uniform int job;            // 0 copy, 1 merge, 2 add
uniform sampler2D A, B, W, M;
uniform sampler3D la, lb, lw;
uniform vec3 size;          // steps a side of la, lb, lw; 0: none
uniform float amount, dim, split, unit;
uniform bvec3 has;          // a weight, a window, a window that works outside
uniform mat3 place; uniform vec4 box;
vec3 read(sampler3D t, float n, vec3 c){
  vec3 p=clamp(c,0.0,1.0)*(n-1.0); vec3 o=min(floor(p),vec3(n-2.0)); vec3 f=p-o; ivec3 i=ivec3(o);
  vec3 v0=texelFetch(t,i,0).rgb, v1=texelFetch(t,i+ivec3(1),0).rgb;
  #define AT(x,y,z) texelFetch(t,i+ivec3(x,y,z),0).rgb
  if(f.r>f.g){
    if(f.g>f.b) return (1.0-f.r)*v0+(f.r-f.g)*AT(1,0,0)+(f.g-f.b)*AT(1,1,0)+f.b*v1;
    if(f.r>f.b) return (1.0-f.r)*v0+(f.r-f.b)*AT(1,0,0)+(f.b-f.g)*AT(1,0,1)+f.g*v1;
    return (1.0-f.b)*v0+(f.b-f.r)*AT(0,0,1)+(f.r-f.g)*AT(1,0,1)+f.g*v1;
  }
  if(f.b>f.g) return (1.0-f.b)*v0+(f.b-f.g)*AT(0,0,1)+(f.g-f.r)*AT(0,1,1)+f.r*v1;
  if(f.b>f.r) return (1.0-f.g)*v0+(f.g-f.b)*AT(0,1,0)+(f.b-f.r)*AT(0,1,1)+f.r*v1;
  return (1.0-f.g)*v0+(f.g-f.r)*AT(0,1,0)+(f.r-f.b)*AT(1,1,0)+f.b*v1;
}
void main(){
  vec4 a=texture(A,uv);
  if(job==0){ colour=vec4(a.rgb*dim,a.a); return; }
  vec3 av=size.x>0.0?read(la,size.x,a.rgb):a.rgb, b=texture(B,uv).rgb, bv=size.y>0.0?read(lb,size.y,b):b;
  if(job==2){ colour=vec4(texture(W,uv).rgb+unit*(bv-av),a.a); return; }
  float w=amount;
  if(has.x){ vec3 k=texture(W,uv).rgb; w*=size.z>0.0?read(lw,size.z,k).r:k.r; }
  if(has.y){
    vec2 q=((place*vec3(uv,1.0)).xy-box.xy)/box.zw;
    float m=(q.x<0.0||q.y<0.0||q.x>1.0||q.y>1.0)?0.0:texture(M,q).r;
    w*=has.z?1.0-m:m;
  }
  // A|B: the left half as it was.
  if(split>0.0&&(place*vec3(uv,1.0)).x<split) w=0.0;
  colour=vec4(mix(av,bv,w),a.a);
}`;

/** The unit nothing is read from: textures are made there. */
const SPARE = 7;
type Target = { tex: WebGLTexture; fbo: WebGLFramebuffer };

export class GradeGl {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private at = new Map<string, WebGLUniformLocation | null>();
  private targets: Target[] = [];
  private source: WebGLTexture;
  private size = [0, 0];
  private tables = new Map<CubeLut, WebGLTexture>();
  private masks = new Map<string, WebGLTexture>();
  private half: boolean;
  private cleaner: NoiseGl | null | undefined;
  lost = false;

  constructor() {
    this.canvas = document.createElement('canvas');
    const gl = this.canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('No WebGL 2 here.');
    this.gl = gl;
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    // Between two steps the picture keeps more than 8 bits.
    this.half = Boolean(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    const shader = (type: number, text: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, text);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'The colour shader did not compile.');
      return s;
    };
    const program = gl.createProgram()!;
    gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'The colour shader did not link.');
    this.program = program;
    gl.useProgram(program);
    for (const [n, name] of ['A', 'B', 'W', 'M', 'la', 'lb', 'lw'].entries()) gl.uniform1i(gl.getUniformLocation(program, name), n);
    // A sampler with no picture of its own kind on its unit stops the drawing.
    const none = gl.createTexture();
    for (const unit of [4, 5, 6]) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_3D, none);
    }
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.none3 = none!;
    this.none2 = this.flat();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.source = this.flat();
    gl.bindVertexArray(gl.createVertexArray());
    gl.disable(gl.BLEND);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  }
  private none2: WebGLTexture;
  private none3: WebGLTexture;

  private set(name: string) {
    if (!this.at.has(name)) this.at.set(name, this.gl.getUniformLocation(this.program, name));
    return this.at.get(name)!;
  }
  /** Made on a unit of its own, so that what a step reads stays where it was bound. */
  private flat() {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0 + SPARE);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return tex;
  }
  private bind(unit: number, tex: WebGLTexture, three = false) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(three ? gl.TEXTURE_3D : gl.TEXTURE_2D, tex);
  }
  private table(lut: CubeLut): WebGLTexture {
    const gl = this.gl;
    let tex = this.tables.get(lut);
    if (tex) {
      this.tables.delete(lut);
      this.tables.set(lut, tex);
      return tex;
    }
    tex = gl.createTexture()!;
    this.bind(SPARE, tex, true);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB32F, lut.size, lut.size, lut.size, 0, gl.RGB, gl.FLOAT, lut.data);
    this.tables.set(lut, tex);
    // A wheel being dragged makes a new one each time.
    if (this.tables.size > 40) {
      const [old, gone] = this.tables.entries().next().value!;
      gl.deleteTexture(gone);
      this.tables.delete(old);
    }
    return tex;
  }
  private mask(win: GradeWindow): WebGLTexture {
    const gl = this.gl;
    const { shape, soft, path, w, h } = win;
    const key = JSON.stringify([shape, soft, path, shape === 'draw' ? [w, h] : 0]);
    let tex = this.masks.get(key);
    if (!tex) {
      tex = this.flat();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 256, 0, gl.RED, gl.UNSIGNED_BYTE, windowMask(win, 256));
      this.masks.set(key, tex);
      if (this.masks.size > 40) {
        const [old, gone] = this.masks.entries().next().value!;
        gl.deleteTexture(gone);
        this.masks.delete(old);
      }
    }
    return tex;
  }
  private target(n: number): Target {
    const gl = this.gl;
    while (this.targets.length <= n) {
      const tex = this.flat();
      const [w, h] = this.size;
      if (this.half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      this.targets.push({ tex, fbo });
    }
    return this.targets[n];
  }
  /** What takes noise off, made when first needed; null where the card cannot. */
  private noise(): NoiseGl | null {
    if (this.cleaner === undefined) {
      try {
        this.cleaner = new NoiseGl(this.gl);
      } catch (err) {
        console.warn('Noise is taken off in the MP4 only:', err);
        this.cleaner = null;
      }
    }
    return this.cleaner;
  }
  private paint(to: Target | null, job: number) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.fbo ?? null);
    gl.viewport(0, 0, this.size[0], this.size[1]);
    gl.uniform1i(this.set('job'), job);
    // A picture's first row is at the top; a canvas's is at its foot.
    gl.uniform1f(this.set('flip'), to ? 0 : 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** `source` (`w` by `h`) through the passes, on this canvas, its noise taken off first; copy it before the next is drawn. False: the card gave up, and nothing was drawn. */
  draw(source: TexImageSource, w: number, h: number, passes: GradePass[], { place = WHOLE, dim = 1, split = 0, noise = null }: { place?: Place; dim?: number; split?: number; noise?: NoiseNow | null } = {}): boolean {
    const gl = this.gl;
    if (this.lost || w < 1 || h < 1) return false;
    if (this.size[0] !== w || this.size[1] !== h) {
      for (const t of this.targets) {
        gl.deleteTexture(t.tex);
        gl.deleteFramebuffer(t.fbo);
      }
      this.targets = [];
      this.size = [w, h];
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const clean = noise && this.noise();
    let from = this.source;
    if (clean) {
      // A|B is of the frame, which this picture may be only a part of.
      from = clean.run(source, w, h, noise, place[2] === 0 && place[0] > 0 ? (split - place[4]) / place[0] : 0);
      gl.useProgram(this.program);
      this.bind(0, from);
    } else {
      this.bind(0, from);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }
    for (const unit of [1, 2, 3]) this.bind(unit, this.none2);
    for (const unit of [4, 5, 6]) this.bind(unit, this.none3, true);
    gl.uniform1f(this.set('dim'), dim);
    gl.uniform1f(this.set('split'), split);
    gl.uniform1f(this.set('unit'), 1);
    gl.uniformMatrix3fv(this.set('place'), false, [place[0], place[1], 0, place[2], place[3], 0, place[4], place[5], 1]);
    const steps = passes.flatMap((p, n) => p.steps.map((step, i) => ({ step, t: p.t, pass: n, first: i === 0 })));
    if (steps.length === 0) {
      this.paint(null, 0);
      return true;
    }
    // Pictures made so far, of the pass that is on: 0 is what came into it.
    let made: WebGLTexture[] = [from];
    let spare = 0;
    if (dim < 0.999) {
      const t = this.target(spare++);
      this.paint(t, 0);
      made = [t.tex];
    }
    const sizes = [0, 0, 0];
    const use = (unit: number, part: Part | undefined) => {
      this.bind(unit, part ? made[part.reg] : this.none2);
      const lut = part?.lut;
      sizes[unit] = lut ? lut.size : 0;
      this.bind(4 + unit, lut ? this.table(lut) : this.none3, true);
    };
    for (const [n, { step, t, first }] of steps.entries()) {
      if (first && n > 0) {
        // The next look works on what the last one made; its own pictures start again.
        made = [made[made.length - 1]];
      }
      const last = n === steps.length - 1;
      if (step.kind === 'add') {
        let sum = made[step.base.reg];
        if (step.base.lut) {
          // The base through its own table first: the sum starts from it.
          const to = this.target(spare++);
          use(0, step.base);
          use(1, step.base);
          use(2, undefined);
          gl.uniform3f(this.set('size'), sizes[0], sizes[1], 0);
          gl.uniform3i(this.set('has'), 0, 0, 0);
          gl.uniform1f(this.set('amount'), 0);
          this.paint(to, 1);
          sum = to.tex;
        }
        for (const [k, of] of step.of.entries()) {
          use(0, step.base);
          use(1, of);
          this.bind(2, sum);
          this.bind(6, this.none3, true);
          gl.uniform3f(this.set('size'), sizes[0], sizes[1], 0);
          const end = last && k === step.of.length - 1;
          const to = end ? null : this.target(spare++);
          this.paint(to, 2);
          if (to) sum = to.tex;
        }
        if (!last) made.push(sum);
        continue;
      }
      use(0, step.a);
      use(1, step.b);
      use(2, step.weight);
      gl.uniform3f(this.set('size'), sizes[0], sizes[1], sizes[2]);
      gl.uniform1f(this.set('amount'), step.amount ?? 1);
      gl.uniform3i(this.set('has'), step.weight ? 1 : 0, step.window ? 1 : 0, step.window?.outside ? 1 : 0);
      if (step.window) {
        const { x, y } = windowAt(step.window, t);
        this.bind(3, this.mask(step.window));
        gl.uniform4f(this.set('box'), x - step.window.w / 2, y - step.window.h / 2, step.window.w, step.window.h);
      }
      const to = last ? null : this.target(spare++);
      this.paint(to, 1);
      if (to) made.push(to.tex);
    }
    return true;
  }
}

let one: GradeGl | null | undefined;
/** The page's own, made when first needed; null where the graphics card cannot (the SVG filter then comes near it). */
export const gradeGl = (): GradeGl | null => {
  if (one?.lost) one = undefined;
  if (one === undefined) {
    try {
      one = new GradeGl();
    } catch (err) {
      console.warn('Colour is shown by the page, not the graphics card:', err);
      one = null;
    }
  }
  return one;
};

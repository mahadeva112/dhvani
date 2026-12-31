import { NOISE_REACH, noiseSums } from '../server/lib/noiseClean.js';
import type { NoiseClean } from './videoLooks.ts';

/*
 * Noise reduction on the graphics card, for the preview: the sums ffmpeg's
 * atadenoise and guided run for the MP4 (server/lib/noiseClean.js), on the
 * same brightness and colour. Frames before the one shown are kept as they
 * play; stopped, those either side of it are read from the file
 * (services/nearFrames.ts) and it is exactly the MP4's.
 */

/** What the noise is taken off with, at a moment of a picture. */
export interface NoiseNow {
  clean: NoiseClean;
  /** Whose frames these are, and which one this is (its own time in its file). */
  of: string;
  moment: number;
  /** Frames either side of it, the nearest first; without them, those that played before it. */
  near?: { before: TexImageSource[]; after: TexImageSource[] } | null;
}
/** Two frames this far apart are not one after another: a jump. */
const NEXT = 0.2;
const MOST = 4;

const VERTEX = `#version 300 es
out vec2 uv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); uv=p; gl_Position=vec4(p*2.0-1.0,0.0,1.0); }`;
const HEAD = `#version 300 es
precision highp float; in vec2 uv; uniform vec2 px;
// Brightness and colour as a video keeps them, black at 16 of 255.
vec3 toVideo(vec3 c){ float y=dot(c,vec3(.2126,.7152,.0722)); return vec3((16.+219.*y)/255.,(128.+224.*(c.b-y)/1.8556)/255.,(128.+224.*(c.r-y)/1.5748)/255.); }
vec3 toScreen(vec3 v){ float y=(v.x*255.-16.)/219., b=y+1.8556*(v.y*255.-128.)/224., r=y+1.5748*(v.z*255.-128.)/224.; return vec3(r,(y-.2126*r-.0722*b)/.7152,b); }
`;
/** Over time: outwards from the frame, each way until it is no longer the same thing. */
const TIME = `${HEAD}
uniform sampler2D now, b0,b1,b2,b3, a0,a1,a2,a3; uniform ivec2 have; uniform float near, all; out vec4 colour;
void main(){
  vec4 raw=texture(now,uv); vec3 c=toVideo(raw.rgb), sum=c, n=vec3(1.), far, on; vec3 v,d;
  #define TAKE(t,i,h) if(i<h){ v=toVideo(texture(t,uv).rgb); d=abs(c-v); far+=d; on*=step(d,vec3(near))*step(far,vec3(all)); sum+=on*v; n+=on; }
  far=vec3(0.); on=vec3(1.); TAKE(b0,0,have.x) TAKE(b1,1,have.x) TAKE(b2,2,have.x) TAKE(b3,3,have.x)
  far=vec3(0.); on=vec3(1.); TAKE(a0,0,have.y) TAKE(a1,1,have.y) TAKE(a2,2,have.y) TAKE(a3,3,have.y)
  colour=vec4(sum/n,raw.a);
}`;
/** In the picture, first half: round each pixel, how much is an edge. A video's colour has half as many pixels as its brightness, so it is looked at twice as far. */
const ROUND = `${HEAD}
uniform sampler2D now; uniform vec2 eps; layout(location=0) out vec4 A; layout(location=1) out vec4 B;
const int R=${NOISE_REACH};
void main(){
  vec3 m=vec3(0.), s=vec3(0.);
  for(int j=-R;j<=R;j++) for(int i=-R;i<=R;i++){ vec2 o=vec2(i,j)*px; vec3 v=vec3(texture(now,uv+o).x,texture(now,uv+2.*o).yz); m+=v; s+=v*v; }
  float n=float((2*R+1)*(2*R+1)); m/=n; vec3 var=max(s/n-m*m,0.), e=vec3(eps.x,eps.yy);
  vec3 a=mix(vec3(1.),var/(var+max(e,1e-9)),step(1e-9,e));
  A=vec4(a,1.); B=vec4(m*(1.-a),1.);
}`;
const LAY = `${HEAD}
uniform sampler2D now, A, B, raw; uniform bool space; uniform float split; out vec4 colour;
const int R=${NOISE_REACH};
void main(){
  vec4 v=texture(now,uv); vec3 q=v.xyz;
  if(space){
    vec3 a=vec3(0.), b=vec3(0.);
    for(int j=-R;j<=R;j++) for(int i=-R;i<=R;i++){ vec2 o=vec2(i,j)*px; a+=vec3(texture(A,uv+o).x,texture(A,uv+2.*o).yz); b+=vec3(texture(B,uv+o).x,texture(B,uv+2.*o).yz); }
    float n=float((2*R+1)*(2*R+1)); q=a/n*v.xyz+b/n;
  }
  colour=uv.x<split?texture(raw,uv):vec4(clamp(toScreen(q),0.,1.),v.a);
}`;

type Program = { p: WebGLProgram; at: Map<string, WebGLUniformLocation | null> };
interface Played {
  moments: number[];
  frames: WebGLTexture[];
}

export class NoiseGl {
  private gl: WebGL2RenderingContext;
  private programs = new Map<string, Program>();
  private size = [0, 0];
  private made: { tex: WebGLTexture; fbo: WebGLFramebuffer }[] = [];
  private pair: { a: WebGLTexture; b: WebGLTexture; fbo: WebGLFramebuffer } | null = null;
  private played = new Map<string, Played>();
  private beside = new Map<TexImageSource, WebGLTexture>();

  /** Null where the card cannot keep more than 8 bits between two passes. */
  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('No half-float pictures here.');
    this.program('time', TIME, ['now', 'b0', 'b1', 'b2', 'b3', 'a0', 'a1', 'a2', 'a3']);
    this.program('round', ROUND, ['now']);
    this.program('lay', LAY, ['now', 'A', 'B', 'raw']);
  }
  private program(name: string, text: string, samplers: string[]) {
    const gl = this.gl;
    const p = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, text]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'The noise shader did not compile.');
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'The noise shader did not link.');
    gl.useProgram(p);
    samplers.forEach((s, unit) => gl.uniform1i(gl.getUniformLocation(p, s), unit));
    this.programs.set(name, { p, at: new Map() });
  }
  private use(name: string) {
    const program = this.programs.get(name)!;
    this.gl.useProgram(program.p);
    return (u: string) => {
      if (!program.at.has(u)) program.at.set(u, this.gl.getUniformLocation(program.p, u));
      return program.at.get(u)!;
    };
  }
  private texture() {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return tex;
  }
  private target(tex: WebGLTexture[]) {
    const gl = this.gl;
    const [w, h] = this.size;
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    tex.forEach((t, n) => {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + n, gl.TEXTURE_2D, t, 0);
    });
    gl.drawBuffers(tex.map((_t, n) => gl.COLOR_ATTACHMENT0 + n));
    return fbo;
  }
  private bind(list: (WebGLTexture | null)[]) {
    const gl = this.gl;
    list.forEach((t, n) => {
      gl.activeTexture(gl.TEXTURE0 + n);
      gl.bindTexture(gl.TEXTURE_2D, t);
    });
  }
  private paint(fbo: WebGLFramebuffer) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, this.size[0], this.size[1]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  private upload(tex: WebGLTexture, source: TexImageSource) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  /** The frame put with those that played before it: its own picture, and theirs, the nearest first. */
  private put(source: TexImageSource, { of, moment }: NoiseNow, keep: number): { now: WebGLTexture; before: WebGLTexture[] } {
    const gl = this.gl;
    let was = this.played.get(of);
    if (!was) {
      this.played.set(of, (was = { moments: [], frames: [] }));
      // A picture no longer drawn (another video) lets go of its frames.
      if (this.played.size > 3) {
        const [old, gone] = this.played.entries().next().value!;
        gone.frames.forEach((t) => gl.deleteTexture(t));
        this.played.delete(old);
      }
    }
    const last = was.moments[was.moments.length - 1];
    if (last !== moment) {
      if (last === undefined || moment < last || moment - last > NEXT) {
        was.frames.forEach((t) => gl.deleteTexture(t));
        was.frames = [];
        was.moments = [];
      }
      // The oldest one's room is the new one's.
      const tex = was.frames.length > keep ? was.frames.shift()! : this.texture();
      if (was.moments.length > keep) was.moments.shift();
      was.frames.push(tex);
      was.moments.push(moment);
    }
    const now = was.frames[was.frames.length - 1];
    this.upload(now, source);
    return { now, before: was.frames.slice(0, -1).reverse() };
  }
  private kept(source: TexImageSource): WebGLTexture {
    let tex = this.beside.get(source);
    if (tex) this.beside.delete(source);
    else {
      tex = this.texture();
      this.upload(tex, source);
    }
    this.beside.set(source, tex);
    if (this.beside.size > 2 * MOST) {
      const [old, gone] = this.beside.entries().next().value!;
      this.gl.deleteTexture(gone);
      this.beside.delete(old);
    }
    return tex;
  }

  /** The picture with the noise off it, as a texture good until the next; the left `split` of it as it came. */
  run(source: TexImageSource, w: number, h: number, noise: NoiseNow, split = 0): WebGLTexture {
    const gl = this.gl;
    if (this.size[0] !== w || this.size[1] !== h) {
      for (const t of this.made) (gl.deleteTexture(t.tex), gl.deleteFramebuffer(t.fbo));
      if (this.pair) (gl.deleteTexture(this.pair.a), gl.deleteTexture(this.pair.b), gl.deleteFramebuffer(this.pair.fbo));
      this.size = [w, h];
      this.made = [0, 1].map(() => {
        const tex = this.texture();
        return { tex, fbo: this.target([tex]) };
      });
      const [a, b] = [this.texture(), this.texture()];
      this.pair = { a, b, fbo: this.target([a, b]) };
    }
    const { time, light, colour } = noiseSums(noise.clean);
    const side = time?.side ?? 0;
    const { now, before } = this.put(source, noise, side);
    const near = side > 0 ? noise.near : null;
    const [back, on] = near ? [near.before.slice(0, side).map((f) => this.kept(f)), near.after.slice(0, side).map((f) => this.kept(f))] : [before.slice(0, side), []];
    const fill = (list: WebGLTexture[]) => Array.from({ length: MOST }, (_, n) => list[n] ?? now);
    const u1 = this.use('time');
    this.bind([now, ...fill(back), ...fill(on)]);
    gl.uniform2i(u1('have'), back.length, on.length);
    gl.uniform1f(u1('near'), time?.near ?? 0);
    gl.uniform1f(u1('all'), time?.all ?? 0);
    this.paint(this.made[0].fbo);
    const space = light > 0 || colour > 0;
    if (space) {
      const u2 = this.use('round');
      this.bind([this.made[0].tex]);
      gl.uniform2f(u2('px'), 1 / w, 1 / h);
      gl.uniform2f(u2('eps'), light, colour);
      this.paint(this.pair!.fbo);
    }
    const u3 = this.use('lay');
    this.bind([this.made[0].tex, space ? this.pair!.a : now, space ? this.pair!.b : now, now]);
    gl.uniform2f(u3('px'), 1 / w, 1 / h);
    gl.uniform1i(u3('space'), space ? 1 : 0);
    gl.uniform1f(u3('split'), split);
    this.paint(this.made[1].fbo);
    return this.made[1].tex;
  }
}

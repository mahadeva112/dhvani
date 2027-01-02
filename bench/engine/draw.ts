/*
 * All of a moment's picture drawn on the graphics card in one place, in half
 * floats: V1, the clips over it, then the look as a table. What the viewer
 * shows and what an MP4 would be made of are the same call.
 */
export interface Layer {
  texture: WebGLTexture;
  /** As a clip's transform in Video edit: shares of the frame, degrees. */
  zoom: number;
  x: number;
  y: number;
  rotation: number;
  opacity: number;
  /** A green screen: how much of each colour goes into each (3 rows of 4) and into how solid it is (4), as server/lib/clipFx.js chromaMatrix has it. */
  key?: { rgb: number[][]; alpha: number[] };
  /** An oval, as a clip's mask in Video edit: shares of the clip's picture. */
  mask?: { x: number; y: number; w: number; h: number; feather: number };
}
const VERTEX = `#version 300 es
uniform vec4 m; uniform vec2 at; out vec2 uv;
void main(){ vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1); uv=vec2(p.x,p.y); vec2 q=p-0.5; vec2 r=vec2(m.x*q.x+m.y*q.y,m.z*q.x+m.w*q.y)+at; gl_Position=vec4(r.x*2.0,-r.y*2.0,0.0,1.0); }`;
const LAYER = `#version 300 es
precision highp float; in vec2 uv; out vec4 c; uniform sampler2D t; uniform float a; uniform vec2 on; uniform mat4 key; uniform vec4 oval; uniform float soft;
void main(){
  vec3 p=texture(t,uv).rgb; float k=a;
  if(on.x>0.0){ vec4 q=clamp(vec4(p,1.0)*key,0.0,1.0); p=q.rgb; k*=q.a; }
  if(on.y>0.0) k*=clamp((1.0-length((uv-oval.xy)/(oval.zw*0.5)))/soft,0.0,1.0);
  c=vec4(p*k,k);
}`;
const LOOK = `#version 300 es
precision highp float; precision highp sampler3D; in vec2 uv; out vec4 c; uniform sampler2D t; uniform sampler3D lut; uniform float n;
void main(){ vec3 x=clamp(texture(t,vec2(uv.x,1.0-uv.y)).rgb,0.0,1.0); c=vec4(texture(lut,(x*(n-1.0)+0.5)/n).rgb,1.0); }`;

export class Draw {
  readonly gl: WebGL2RenderingContext;
  readonly width: number;
  readonly height: number;
  private layer: WebGLProgram;
  private look: WebGLProgram;
  private target: WebGLTexture;
  private into: WebGLFramebuffer;
  private lut: WebGLTexture;
  private n = 33;
  constructor(canvas: HTMLCanvasElement | OffscreenCanvas, table: (r: number, g: number, b: number) => [number, number, number]) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, desynchronized: true, preserveDrawingBuffer: true }) as WebGL2RenderingContext;
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('No half floats to draw in.');
    gl.getExtension('OES_texture_float_linear');
    this.gl = gl;
    this.width = canvas.width;
    this.height = canvas.height;
    const program = (fragment: string) => {
      const p = gl.createProgram()!;
      for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
        const s = gl.createShader(type)!;
        gl.shaderSource(s, source);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      return p;
    };
    this.layer = program(LAYER);
    this.look = program(LOOK);
    this.target = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.target);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, this.width, this.height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    this.into = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.into);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.target, 0);
    const { n } = this;
    const data = new Float32Array(n * n * n * 4);
    for (let b = 0, i = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++, i += 4) data.set([...table(r / (n - 1), g / (n - 1), b / (n - 1)), 1], i);
    this.lut = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_3D, this.lut);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, n, n, n, 0, gl.RGBA, gl.FLOAT, data);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE);
  }
  /** Each uniform's place, looked up once. */
  private places = new Map<string, WebGLUniformLocation | null>();
  private at(p: WebGLProgram, name: string) {
    const key = (p === this.look ? 'l' : 'p') + name;
    if (!this.places.has(key)) this.places.set(key, this.gl.getUniformLocation(p, name));
    return this.places.get(key)!;
  }
  draw(layers: Layer[]) {
    const { gl } = this;
    gl.viewport(0, 0, this.width, this.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.into);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.layer);
    gl.activeTexture(gl.TEXTURE0);
    const shape = this.width / this.height;
    for (const l of layers) {
      const [c, s] = [Math.cos((l.rotation * Math.PI) / 180), Math.sin((l.rotation * Math.PI) / 180)];
      // Turned in the picture's own pixels, which are as wide as they are high.
      gl.uniform4f(this.at(this.layer, 'm'), c * l.zoom, (-s * l.zoom) / shape, s * l.zoom * shape, c * l.zoom);
      gl.uniform2f(this.at(this.layer, 'at'), l.x, l.y);
      gl.uniform1f(this.at(this.layer, 'a'), l.opacity);
      gl.uniform2f(this.at(this.layer, 'on'), l.key ? 1 : 0, l.mask ? 1 : 0);
      // A vector times the matrix: each column is a row of the sum.
      if (l.key) gl.uniformMatrix4fv(this.at(this.layer, 'key'), false, [...l.key.rgb[0], ...l.key.rgb[1], ...l.key.rgb[2], ...l.key.alpha]);
      if (l.mask) {
        gl.uniform4f(this.at(this.layer, 'oval'), l.mask.x, l.mask.y, l.mask.w, l.mask.h);
        gl.uniform1f(this.at(this.layer, 'soft'), Math.max(0.001, l.mask.feather));
      }
      gl.bindTexture(gl.TEXTURE_2D, l.texture);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.look);
    gl.uniform4f(this.at(this.look, 'm'), 1, 0, 0, 1);
    gl.uniform2f(this.at(this.look, 'at'), 0, 0);
    gl.uniform1i(this.at(this.look, 't'), 0);
    gl.uniform1i(this.at(this.look, 'lut'), 1);
    gl.uniform1f(this.at(this.look, 'n'), this.n);
    gl.bindTexture(gl.TEXTURE_2D, this.target);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, this.lut);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.activeTexture(gl.TEXTURE0);
  }
}

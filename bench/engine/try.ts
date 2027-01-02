import { Draw, type Layer } from './draw';
import { Reel, Source } from './source';

/*
 * The sample engine on its own timeline, measured: playing, jumping, playing
 * backwards, and making a film's frames. It was run inside the real app's page,
 * beside what the app does today; what came of it is in README.md.
 */
export interface Place {
  /** Where the layer starts on the timeline, and where in its file. */
  start: number;
  from: number;
  zoom: number;
  x: number;
  y: number;
  rotation: number;
  opacity: number;
  key?: Layer['key'];
  mask?: Layer['mask'];
}
type Table = (r: number, g: number, b: number) => [number, number, number];
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const frame = () => new Promise<number>((done) => requestAnimationFrame(done));
const sorted = (list: number[]) => [...list].sort((a, b) => a - b);
const part = (list: number[], share: number) => Math.round((sorted(list)[Math.min(list.length - 1, Math.floor(list.length * share))] ?? 0) * 10) / 10;

export class Try {
  readonly canvas: HTMLCanvasElement;
  private draw: Draw;
  private sources: Source[];
  private places: Place[];
  private shown: (number | null)[] = [];
  private constructor(canvas: HTMLCanvasElement, draw: Draw, sources: Source[], places: Place[]) {
    [this.canvas, this.draw, this.sources, this.places] = [canvas, draw, sources, places];
  }
  static async open(files: Blob[], places: Place[], table: Table, width: number, height: number) {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [width, height];
    canvas.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;width:640px;';
    document.body.append(canvas);
    const draw = new Draw(canvas, table);
    return new Try(canvas, draw, await Promise.all(files.map((f) => Source.open(f, draw.gl))), places);
  }
  /** Draws the moment `t`; false when a layer's frame is not there yet (what was drawn before stays). */
  private at(t: number, way: 1 | -1 = 1, whole = true): boolean {
    const layers: Layer[] = [];
    const ids: (number | null)[] = [];
    let there = true;
    this.sources.forEach((s, n) => {
      const p = this.places[n];
      const own = t - p.start + p.from;
      if (t < p.start || own >= s.track.seconds) return void ids.push(null);
      s.want(own, way);
      const f = s.frame(own);
      if (!f) return void ((there = false), ids.push(null));
      ids.push(f.id);
      layers.push({ texture: f.texture, zoom: p.zoom, x: p.x, y: p.y, rotation: p.rotation, opacity: p.opacity, key: p.key, mask: p.mask });
    });
    if (!there && whole) return false;
    this.draw.draw(layers);
    this.shown = ids;
    return there;
  }
  /** Plays from `t` for `seconds` at `rate` (below 0: backwards). */
  async play(t: number, seconds: number, rate = 1) {
    const way = rate < 0 ? -1 : 1;
    while (!this.at(t, way)) await wait(4);
    await wait(250);
    const steps: number[] = [];
    const work: number[] = [];
    const pictures: number[] = [];
    let missed = 0;
    let last = '';
    const began = await frame();
    for (let now = began; now - began < seconds * 1000; now = await frame()) {
      steps.push(now);
      const s = performance.now();
      const there = this.at(t + ((now - began) / 1000) * rate, way);
      work.push(performance.now() - s);
      if (!there) missed += 1;
      const is = this.shown.join();
      if (there && is !== last) pictures.push(now);
      last = is;
    }
    const gaps = (l: number[]) => l.slice(1).map((x, n) => x - l[n]);
    return { page: Math.round((steps.length / seconds) * 10) / 10, slowest1in100: Math.round(part(gaps(steps), 0.99)), pictures: Math.round((pictures.length / seconds) * 10) / 10, longest: Math.round(Math.max(...gaps(pictures))), missed, ownWorkMs: part(work, 0.5), ownWorst: part(work, 0.99) };
  }
  /** How long each jump takes, from the asking to all layers drawn. */
  async jumps(to: number[]) {
    const took: number[] = [];
    for (const t of to) {
      const s = performance.now();
      while (!this.at(t)) await new Promise((done) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = done; port2.postMessage(0); });
      this.draw.gl.finish();
      took.push(Math.round(performance.now() - s));
      await wait(150);
    }
    return took;
  }
  /** The picture at `t`, as a file. */
  async picture(t: number) {
    while (!this.at(t)) await wait(4);
    return this.canvas.toDataURL('image/png');
  }
  /**
   * A film as an export would make it: every frame of every file, drawn by the very code the viewer uses, and given
   * to the computer's own encoder. With `see`, nothing is encoded and that moment's picture is given back.
   */
  static async film(files: Blob[], places: Place[], table: Table, width: number, height: number, seconds: number, fps: number, see: number | null = null) {
    const canvas = new OffscreenCanvas(width, height);
    const draw = new Draw(canvas, table);
    const { gl } = draw;
    const reels = await Promise.all(files.map((f) => Reel.open(f)));
    const textures = reels.map((r) => {
      const texture = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, r.track.width, r.track.height);
      for (const [k, x] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, x);
      return texture;
    });
    let bytes = 0;
    let wrong = '';
    const encoder = new VideoEncoder({ output: (c) => (bytes += c.byteLength), error: (e) => (wrong = String(e)) });
    encoder.configure({ codec: 'avc1.640033', width, height, bitrate: 20e6, framerate: fps, hardwareAcceleration: 'prefer-hardware', latencyMode: 'quality' });
    const began = performance.now();
    const frames = Math.round(seconds * fps);
    try {
      for (let n = see === null ? 0 : Math.round(see * fps); n < frames; n++) {
        const t = n / fps;
        const layers: Layer[] = [];
        for (const [k, r] of reels.entries()) {
          const p = places[k];
          const own = t - p.start + p.from;
          if (t < p.start - 1e-6 || own >= r.track.seconds) continue;
          gl.bindTexture(gl.TEXTURE_2D, textures[k]);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, await r.frame(own));
          layers.push({ texture: textures[k], zoom: p.zoom, x: p.x, y: p.y, rotation: p.rotation, opacity: p.opacity, key: p.key, mask: p.mask });
        }
        draw.draw(layers);
        if (see !== null) {
          const blob = await canvas.convertToBlob({ type: 'image/png' });
          return { picture: await new Promise<string>((done) => Object.assign(new FileReader(), { onload(this: FileReader) { done(this.result as string); } }).readAsDataURL(blob)) };
        }
        const f = new VideoFrame(canvas, { timestamp: Math.round((n * 1e6) / fps) });
        encoder.encode(f, { keyFrame: n % (fps * 2) === 0 });
        f.close();
        while (encoder.encodeQueueSize > 6) await wait(1);
      }
      await encoder.flush();
    } finally {
      reels.forEach((r) => r.close());
      encoder.close();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    const took = (performance.now() - began) / 1000;
    return { frames, seconds: Math.round(took * 10) / 10, framesASecond: Math.round(frames / took), megabytes: Math.round(bytes / 1e5) / 10, wrong };
  }
  /** What is kept on the graphics card, megabytes. */
  kept() {
    return Math.round(this.sources.reduce((sum, s) => sum + s.textures * s.track.width * s.track.height * 4, 0) / 1e6);
  }
  close() {
    this.sources.forEach((s) => s.close());
    this.canvas.remove();
  }
}
(globalThis as unknown as { EngineTry: typeof Try }).EngineTry = Try;

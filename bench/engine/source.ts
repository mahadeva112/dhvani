import { readPictureTrack, type PictureTrack } from './mp4';

/*
 * One file's frames, decoded by the computer's own decoder (WebCodecs) and
 * kept on the graphics card: the stretch the playhead is in, those it goes
 * to next and the one it came from. A frame asked for is there, or is being
 * decoded; nothing is ever sought.
 */
type Held = { frames: (WebGLTexture | null)[]; whole: boolean; used: number };

export class Source {
  readonly track: PictureTrack;
  private file: Blob;
  private gl: WebGL2RenderingContext;
  private decoder: VideoDecoder;
  private held = new Map<number, Held>();
  private spare: WebGLTexture[] = [];
  private tick = 0;
  private row: Promise<void> = Promise.resolve();
  private bytes = new Map<number, Promise<Uint8Array>>();
  /** Stretches kept ahead in the direction it plays, and behind. */
  ahead = 2;
  made = 0;
  textures = 0;

  private constructor(file: Blob, track: PictureTrack, gl: WebGL2RenderingContext) {
    this.file = file;
    this.track = track;
    this.gl = gl;
    this.decoder = new VideoDecoder({ output: (frame) => this.take(frame), error: (e) => console.error('decoder', e) });
    this.ready();
  }
  private ready() {
    const { track } = this;
    this.decoder.configure({ codec: track.codec, description: track.description, codedWidth: track.width, codedHeight: track.height, hardwareAcceleration: 'prefer-hardware', optimizeForLatency: false });
  }
  static async open(file: Blob, gl: WebGL2RenderingContext) {
    return new Source(file, await readPictureTrack(file), gl);
  }

  /** The stretch `t` is in, and its frame there. */
  private find(t: number): [number, number] {
    const { gops } = this.track;
    const at = Math.max(0, Math.min(this.track.seconds - 1e-4, t)) + 1e-4;
    let lo = 0;
    let hi = gops.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (gops[mid].from <= at) lo = mid;
      else hi = mid - 1;
    }
    const { shown } = gops[lo];
    let n = shown.length - 1;
    while (n > 0 && shown[n] > at) n -= 1;
    return [lo, n];
  }
  /** The frame shown at `t`, or null while it is being decoded. */
  frame(t: number): { texture: WebGLTexture; id: number } | null {
    const [g, n] = this.find(t);
    const held = this.held.get(g);
    if (held) held.used = ++this.tick;
    const texture = held?.frames[n];
    return texture ? { texture, id: g * 1000 + n } : null;
  }
  /** Has what is needed from `t` on decoded, going `way`. Call it at every step. */
  want(t: number, way: 1 | -1 = 1) {
    const [g] = this.find(t);
    // A jump: what was being decoded for the old place is dropped, and this stretch is the first in the row.
    if (!this.held.has(g) && this.held.size) {
      this.decoder.reset();
      this.ready();
      this.row = Promise.resolve();
      for (const [k, h] of this.held) {
        if (h.whole) continue;
        for (const x of h.frames) if (x) this.spare.push(x);
        this.held.delete(k);
      }
    }
    for (let k = 0; k <= this.ahead; k++) void this.decode(g + k * way);
    void this.decode(g - way, true);
    // What is furthest from use goes, its pictures used again.
    const most = this.ahead + 3;
    while (this.held.size > most) {
      const far = [...this.held].filter(([k, h]) => h.whole && Math.abs(k - g) > 1).sort((a, b) => Math.abs(b[0] - g) - Math.abs(a[0] - g))[0];
      if (!far) break;
      for (const f of far[1].frames) if (f) this.spare.push(f);
      this.held.delete(far[0]);
    }
  }
  private read(g: number) {
    let bytes = this.bytes.get(g);
    if (!bytes) {
      const s = this.track.gops[g].samples;
      const from = Math.min(...s.map((x) => x.offset));
      const to = Math.max(...s.map((x) => x.offset + x.size));
      bytes = this.file.slice(from, to).arrayBuffer().then((b) => new Uint8Array(b));
      this.bytes.set(g, bytes);
      if (this.bytes.size > 12) this.bytes.delete(this.bytes.keys().next().value!);
    }
    return bytes;
  }
  private async decode(g: number, onlyIfHeld = false) {
    const gop = this.track.gops[g];
    if (!gop || this.held.has(g) || onlyIfHeld) return;
    const held: Held = { frames: gop.samples.map(() => null), whole: false, used: ++this.tick };
    this.held.set(g, held);
    const base = Math.min(...gop.samples.map((x) => x.offset));
    // Read side by side, decoded in the order asked for.
    const before = this.row;
    const reading = this.read(g);
    let done = () => {};
    this.row = new Promise<void>((next) => (done = next));
    const bytes = await reading;
    await before;
    done();
    if (this.held.get(g) !== held) return;
    for (const s of gop.samples)
      this.decoder.decode(new EncodedVideoChunk({ type: s.key ? 'key' : 'delta', timestamp: Math.round(s.at * 1e6), data: bytes.subarray(s.offset - base, s.offset - base + s.size) }));
    await this.decoder.flush().then(() => (held.whole = true), () => undefined);
  }
  private take(frame: VideoFrame) {
    const [g, n] = this.find(frame.timestamp / 1e6);
    const held = this.held.get(g);
    if (held && !held.frames[n]) {
      const { gl } = this;
      let texture = this.spare.pop();
      if (!texture) {
        texture = gl.createTexture()!;
        this.textures += 1;
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, frame.displayWidth, frame.displayHeight);
        for (const [k, x] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, x);
      }
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, frame);
      held.frames[n] = texture;
      this.made += 1;
    }
    frame.close();
  }
  close() {
    this.decoder.close();
    for (const h of this.held.values()) for (const f of h.frames) if (f) this.gl.deleteTexture(f);
    for (const f of this.spare) this.gl.deleteTexture(f);
  }
}

/** A file's frames one after another, for making a film of them: a few at a time, however far apart its key frames are. */
export class Reel {
  private decoder: VideoDecoder;
  private samples;
  private next = 0;
  private out: VideoFrame[] = [];
  private tell: (() => void) | null = null;
  private over = false;
  private file: Blob;
  private block: { from: number; bytes: Uint8Array } | null = null;
  readonly track: PictureTrack;
  private constructor(file: Blob, track: PictureTrack) {
    this.file = file;
    this.track = track;
    this.samples = track.gops.flatMap((g) => g.samples);
    this.decoder = new VideoDecoder({
      output: (f) => {
        this.out.push(f);
        this.tell?.();
      },
      error: (e) => console.error('decoder', e),
    });
    this.decoder.configure({ codec: track.codec, description: track.description, codedWidth: track.width, codedHeight: track.height, hardwareAcceleration: 'prefer-hardware' });
  }
  static async open(file: Blob) {
    return new Reel(file, await readPictureTrack(file));
  }
  private async feed() {
    while (this.next < this.samples.length && this.decoder.decodeQueueSize < 6 && this.out.length < 4) {
      const s = this.samples[this.next++];
      if (!this.block || s.offset < this.block.from || s.offset + s.size > this.block.from + this.block.bytes.length) {
        this.block = { from: s.offset, bytes: new Uint8Array(await this.file.slice(s.offset, s.offset + Math.max(s.size, 4 << 20)).arrayBuffer()) };
      }
      const at = s.offset - this.block.from;
      this.decoder.decode(new EncodedVideoChunk({ type: s.key ? 'key' : 'delta', timestamp: Math.round(s.at * 1e6), data: this.block.bytes.subarray(at, at + s.size) }));
    }
    if (this.next >= this.samples.length && !this.over) {
      this.over = true;
      void this.decoder.flush().then(() => this.tell?.());
    }
  }
  /** The frame shown at `t`, which only ever grows; it is this reel's to close. */
  async frame(t: number): Promise<VideoFrame> {
    for (;;) {
      await this.feed();
      // The one before goes as soon as the next one's time has come.
      while (this.out.length > 1 && this.out[1].timestamp / 1e6 <= t + 1e-4) this.out.shift()!.close();
      if (this.out.length > 1 || (this.out.length === 1 && this.over && this.decoder.decodeQueueSize === 0)) return this.out[0];
      await new Promise<void>((done) => {
        this.tell = done;
        setTimeout(done, 20);
      });
    }
  }
  close() {
    this.out.forEach((f) => f.close());
    this.decoder.close();
  }
}

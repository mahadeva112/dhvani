/*
 * The person's cut of each frame, kept by frame number (no browser parts,
 * so it can be tested): the preview and the MP4 draw the same kept cuts.
 */

/** How sure the model is that each pixel is a person, 0–255, row by row, over the video's whole frame. */
export interface PersonMask {
  width: number;
  height: number;
  data: Uint8Array;
}

/** How much of the frame is a person, 0–1. */
export const personShare = (mask: PersonMask) => {
  let n = 0;
  for (let i = 0; i < mask.data.length; i++) if (mask.data[i] > 127) n++;
  return n / Math.max(1, mask.data.length);
};

/** A person is in the frame when at least this much of it is them. */
export const PERSON_SEEN = 0.015;

/** Which frame of a video at `fps` shows at `t` (a seek's time, or a shown frame's own time). */
export const frameAt = (t: number, fps: number) => Math.max(0, Math.floor(t * fps + 0.27));
/** The time to seek to for frame `n`: its middle, so that frame shows. */
export const frameTime = (n: number, fps: number) => (n + 0.5) / fps;

/** The share of a frame's cut taken from the frame before it: edges move a little less from frame to frame, so they do not flicker. */
const CARRY = 0.35;

/**
 * Every frame cut so far of one video, by frame number, so a frame is cut
 * once and then drawn from here as often as it shows. The preview and the
 * MP4 both draw `maskFor`: the frame's cut softened with the one before.
 */
export class MaskStore {
  private raw = new Map<number, PersonMask | null>();
  private soft = new Map<number, PersonMask | null>();
  readonly fps: number;
  /** At most this many frames kept (the least lately used go first): about 80 KB each. */
  readonly cap: number;
  constructor(fps: number, cap = 1200) {
    this.fps = fps;
    this.cap = cap;
  }
  get size() {
    return this.raw.size;
  }
  has(n: number) {
    return this.raw.has(n);
  }
  set(n: number, mask: PersonMask | null) {
    this.raw.delete(n);
    this.raw.set(n, mask);
    this.soft.delete(n);
    this.soft.delete(n + 1);
    while (this.raw.size > this.cap) {
      const oldest = this.raw.keys().next().value as number;
      this.raw.delete(oldest);
      this.soft.delete(oldest);
      this.soft.delete(oldest + 1);
    }
  }
  /** The cut to draw for frame `n` (null: nobody could be cut there), or undefined while it is not cut yet. */
  maskFor(n: number): PersonMask | null | undefined {
    if (this.soft.has(n)) return this.soft.get(n);
    const own = this.raw.get(n);
    if (own === undefined) return undefined;
    // Just used: kept longest.
    this.raw.delete(n);
    this.raw.set(n, own);
    const before = this.raw.get(n - 1);
    let out = own;
    if (own && before && before.width === own.width && before.height === own.height) {
      const data = new Uint8Array(own.data.length);
      for (let i = 0; i < data.length; i++) data[i] = Math.round(own.data[i] * (1 - CARRY) + before.data[i] * CARRY);
      out = { width: own.width, height: own.height, data };
    }
    // Only the last few softened ones are kept: they are quick to make again.
    if (this.soft.size >= 24) this.soft.delete(this.soft.keys().next().value as number);
    this.soft.set(n, out);
    return out;
  }
}


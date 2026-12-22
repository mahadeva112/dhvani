import { apiJson } from './apiClient';
import { openHiddenVideo, seekVideo } from './personCutout';
import { traceFrameOf, type MotionTrace } from './motionCopy';
import { graphemes } from './textOverlay';
import { inkOfText, otherInk, type Rgb } from './graphicParts';
import { grow, lettersIn, motionSpan, presenceOf, textColours, type Presence, type FoundLook, type ReadText, type ScreenFind, type ScreenSample, type ShareBox } from './screenText';

/*
 * Video edit's Screen page, on the page: frames sampled across the video off
 * screen (nothing is uploaded), laid out as sheets of small frames that the
 * model reads in one go, then each find measured from the video's own
 * pixels: its tight box, its colours, when it comes and goes and how.
 */

const COLS = 4;
const ROWS = 4;
const GAP = 6;
/** A sample this like the last one sent is not sent again: it takes the last one's reading. */
const SAME_BLOCK = 9;
/** …unless the last one sent is this old. */
const RESEND_SECONDS = 10;
/** Sheets being read at once. */
const READING = 3;

const stopped = () => new DOMException('Stopped', 'AbortError');

/** A small grey picture (16 × 9 blocks) to tell whether anything changed. */
const blocksOf = (ctx: CanvasRenderingContext2D, video: HTMLVideoElement) => {
  ctx.drawImage(video, 0, 0, 16, 9);
  const d = ctx.getImageData(0, 0, 16, 9).data;
  const out = new Float32Array(16 * 9);
  for (let i = 0; i < out.length; i++) out[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  return out;
};
const changed = (a: Float32Array, b: Float32Array) => {
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > SAME_BLOCK) return true;
  return false;
};

const jpegBase64 = (canvas: HTMLCanvasElement, quality: number) => canvas.toDataURL('image/jpeg', quality).replace(/^data:image\/jpeg;base64,/, '');

export interface ScanProgress {
  /** Up to where the video has been looked at, in seconds. */
  at: number;
  /** Every sample read so far, in time order (the page gathers finds from them). */
  samples: ScreenSample[];
}

/**
 * Looks across the video every `step` seconds from `from`, and reads the text
 * in it: `onProgress` hears each time more has been read. A sample like the
 * one before is not sent (it reads the same). Stops on `signal`.
 */
export const scanScreenText = async (url: string, duration: number, opts: { step: number; from?: number; signal: AbortSignal; onProgress: (p: ScanProgress) => void }) => {
  const { step, signal, onProgress } = opts;
  const video = await openHiddenVideo(url);
  try {
    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;
    // Tiles 320 across for a wide picture, 320 high for a tall one.
    const tileW = vw >= vh ? 320 : Math.round((320 * vw) / vh);
    const tileH = vw >= vh ? Math.round((320 * vh) / vw) : 320;
    const sheet = document.createElement('canvas');
    sheet.width = COLS * tileW + (COLS - 1) * GAP;
    sheet.height = ROWS * tileH + (ROWS - 1) * GAP;
    const sctx = sheet.getContext('2d')!;
    const small = document.createElement('canvas');
    small.width = 16;
    small.height = 9;
    const bctx = small.getContext('2d', { willReadFrequently: true })!;

    const samples: ScreenSample[] = [];
    // Each sample's reading: its own (once its sheet is read), or the one it is like.
    const readOf = new Map<number, ReadText[]>();
    const likeOf = new Map<number, number>();
    let lastBlocks: Float32Array | null = null;
    let lastSent = -Infinity;
    let lastSentIndex = -1;
    let tiles: number[] = [];
    let pending: Promise<void>[] = [];
    let readUpTo = opts.from ?? 0;
    const times: number[] = [];
    for (let t = opts.from ?? 0; t < duration; t += step) times.push(Math.round(t * 1000) / 1000);

    const publish = () => {
      // Samples in order up to the first one still waiting for its sheet.
      samples.length = 0;
      for (let i = 0; i < times.length; i++) {
        const own = readOf.get(i);
        const like = likeOf.get(i);
        const items = own ?? (like !== undefined ? readOf.get(like) : undefined);
        if (!items) break;
        samples.push({ t: times[i], items });
        readUpTo = times[i];
      }
      onProgress({ at: readUpTo, samples: [...samples] });
    };

    const send = (indices: number[]) => {
      const count = indices.length;
      const image = jpegBase64(sheet, 0.78);
      const job = apiJson<{ frames: ReadText[][] }>('/screen-text/read', { body: { image, cols: COLS, rows: ROWS, count }, signal })
        .then((res) => {
          indices.forEach((index, n) => readOf.set(index, res.frames?.[n] ?? []));
          publish();
        });
      pending.push(job);
      const settled = () => {
        pending = pending.filter((p) => p !== job);
      };
      job.then(settled, settled);
      sctx.fillStyle = '#000';
      sctx.fillRect(0, 0, sheet.width, sheet.height);
    };

    sctx.fillStyle = '#000';
    sctx.fillRect(0, 0, sheet.width, sheet.height);
    for (let i = 0; i < times.length; i++) {
      if (signal.aborted) throw stopped();
      await seekVideo(video, times[i], signal);
      const blocks = blocksOf(bctx, video);
      if (lastBlocks && !changed(blocks, lastBlocks) && times[i] - lastSent < RESEND_SECONDS && lastSentIndex >= 0) {
        likeOf.set(i, lastSentIndex);
        continue;
      }
      lastBlocks = blocks;
      lastSent = times[i];
      lastSentIndex = i;
      const n = tiles.length;
      sctx.drawImage(video, (n % COLS) * (tileW + GAP), Math.floor(n / COLS) * (tileH + GAP), tileW, tileH);
      tiles.push(i);
      if (tiles.length === COLS * ROWS) {
        send(tiles);
        tiles = [];
        // No more than READING sheets out at once: the seeking waits for one to come back.
        while (pending.length >= READING) await Promise.race(pending);
      }
    }
    if (tiles.length) send(tiles);
    await Promise.all(pending);
    publish();
  } finally {
    video.removeAttribute('src');
    video.load();
  }
};

/** The pixels of `box` (shares) in the frame `video` shows. */
const grab = (ctx: CanvasRenderingContext2D, video: HTMLVideoElement, box: ShareBox, w: number, h: number) => {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  ctx.drawImage(video, box.x * vw, box.y * vh, Math.max(1, box.w * vw), Math.max(1, box.h * vh), 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h).data;
};
const meanDiff = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
  let sum = 0;
  for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
  return sum / ((a.length / 4) * 3);
};

/** A video off screen that measures finds one after another (its own, so the looking across is not held up). */
export const openMeasurer = async (url: string) => {
  const video = await openHiddenVideo(url);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const aspect = (video.videoWidth || 16) / (video.videoHeight || 9);

  /**
   * One find's look: the letters' tight box (where the frame with the text
   * differs from the frame just before it), their colours, and its start and
   * end found to a tenth of a second with how it came in and went.
   */
  const measure = async (find: ScreenFind, step: number, signal: AbortSignal): Promise<{ start: number; end: number; look: FoundLook }> => {
    const duration = video.duration || find.end + step;
    // The model's box is coarse: look in a bigger spot round it.
    const area = grow(find.box, Math.max(0.02, find.box.h * 0.6), aspect);
    const pw = Math.max(8, Math.min(480, Math.round(area.w * video.videoWidth)));
    const ph = Math.max(4, Math.round((pw * area.h * video.videoHeight) / Math.max(1, area.w * video.videoWidth)));
    canvas.width = pw;
    canvas.height = ph;
    const at = async (t: number) => {
      if (signal.aborted) throw stopped();
      await seekVideo(video, Math.min(Math.max(0, t), duration - 0.01), signal);
      return grab(ctx, video, area, pw, ph);
    };
    const mid = (find.start + find.end) / 2;
    const there = await at(mid);
    const before = await at(find.start - step / 2 - 0.05);
    const after = await at(find.end + step / 2 + 0.05);
    // Where the text is: pixels unlike both the frame before and the frame after.
    const hit = new Uint8Array(pw * ph);
    const rowHits = new Array(ph).fill(0);
    for (let y = 0; y < ph; y++)
      for (let x = 0; x < pw; x++) {
        const i = (y * pw + x) * 4;
        const d = (o: Uint8ClampedArray) => Math.abs(there[i] - o[i]) + Math.abs(there[i + 1] - o[i + 1]) + Math.abs(there[i + 2] - o[i + 2]);
        if (d(before) > 90 && d(after) > 90) {
          hit[y * pw + x] = 1;
          rowHits[y]++;
        }
      }
    // Only its own line: the run of rows with hits round where the model put it, ended by a gap (the line above or below is another find).
    const minHits = Math.max(1, Math.round(pw * 0.003));
    const lineRows = Math.max(2, (find.box.h / area.h) * ph);
    const gap = Math.max(1, Math.round(lineRows * 0.08));
    const middle = Math.min(ph - 1, Math.max(0, Math.round(((find.box.y + find.box.h / 2 - area.y) / area.h) * ph)));
    let seed = -1;
    for (let k = 0; k < ph && seed < 0; k++) for (const y of [middle - k, middle + k]) if (seed < 0 && y >= 0 && y < ph && rowHits[y] >= minHits && Math.abs(y - middle) <= lineRows) seed = y;
    let x0 = pw;
    let y0 = ph;
    let x1 = -1;
    let y1 = -1;
    if (seed >= 0) {
      y0 = y1 = seed;
      for (let y = seed - 1, empty = 0; y >= 0; y--) {
        if (rowHits[y] >= minHits) {
          y0 = y;
          empty = 0;
        } else if (++empty > gap) break;
      }
      for (let y = seed + 1, empty = 0; y < ph; y++) {
        if (rowHits[y] >= minHits) {
          y1 = y;
          empty = 0;
        } else if (++empty > gap) break;
      }
      for (let y = y0; y <= y1; y++)
        for (let x = 0; x < pw; x++)
          if (hit[y * pw + x]) {
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
          }
    }
    // Kept near where the model put it: anything moving in the shot (a head, a hand) also differs from the frames either side.
    const near = grow(find.box, find.box.h * 0.35, aspect);
    const clip = (b: ShareBox): ShareBox | null => {
      const bx0 = Math.max(b.x, near.x);
      const by0 = Math.max(b.y, near.y);
      const bx1 = Math.min(b.x + b.w, near.x + near.w);
      const by1 = Math.min(b.y + b.h, near.y + near.h);
      return bx1 - bx0 > find.box.w * 0.3 && by1 - by0 > find.box.h * 0.3 ? { x: bx0, y: by0, w: bx1 - bx0, h: by1 - by0 } : null;
    };
    const region: ShareBox =
      (x1 > x0 && y1 > y0 && (x1 - x0) * (y1 - y0) > 12
        ? clip({ x: area.x + (x0 / pw) * area.w, y: area.y + (y0 / ph) * area.h, w: ((x1 - x0 + 1) / pw) * area.w, h: ((y1 - y0 + 1) / ph) * area.h })
        : null) ?? find.box;
    await seekVideo(video, mid, signal);
    // The letters themselves, by colour: on a plate the change over time is the whole plate, not the letters. Read with other lines, in those lines' box (and that line of them); else where the letters changed.
    const inBox = find.stack ? grow(find.stack.box, find.stack.box.h * 0.12, aspect) : region;
    const rw = Math.max(8, Math.min(640, Math.round(inBox.w * video.videoWidth)));
    const rh = Math.max(4, Math.round((rw * inBox.h * video.videoHeight) / Math.max(1, inBox.w * video.videoWidth)));
    canvas.width = rw;
    canvas.height = rh;
    const letters = lettersIn(grab(ctx, video, inBox, rw, rh), rw, rh, ((find.box.y - inBox.y) / inBox.h) * rh, ((find.box.y + find.box.h - inBox.y) / inBox.h) * rh, find.stack);
    // On a flat colour (a lower third's plate, a label, a plain wall) a band of that colour hides it; on a textured shot a clean plate does.
    // Measured: plates 6–10, text over a shot 16.
    const ownBox = letters !== null && letters.spread < 12;
    let tight = region;
    let colours: { text: string; band: string } | null = null;
    if (ownBox && letters) {
      tight = { x: inBox.x + (letters.x0 / rw) * inBox.w, y: inBox.y + (letters.y0 / rh) * inBox.h, w: ((letters.x1 - letters.x0 + 1) / rw) * inBox.w, h: ((letters.y1 - letters.y0 + 1) / rh) * inBox.h };
      colours = { text: letters.text, band: letters.band };
    } else {
      // Its colours, inside the letters' box.
      const bw = Math.max(4, Math.round((tight.w / area.w) * pw));
      const bh = Math.max(2, Math.round((tight.h / area.h) * ph));
      canvas.width = bw;
      canvas.height = bh;
      colours = textColours(grab(ctx, video, tight, bw, bh), bw, bh);
    }
    canvas.width = pw;
    canvas.height = ph;
    // How alike a frame is to the text being there: 1 there, 0 as the frame before (or after) it.
    const share = (pix: Uint8ClampedArray, away: Uint8ClampedArray) => {
      const full = meanDiff(there, away);
      if (full < 4) return 1;
      return Math.min(1, Math.max(0, 1 - meanDiff(pix, there) / full));
    };
    // The edge to a tenth of a second: halving between a frame without it and one with it.
    const edge = async (out: number, inside: number, away: Uint8ClampedArray) => {
      let a = out;
      let b = inside;
      for (let k = 0; k < 5 && Math.abs(b - a) > 0.06; k++) {
        const m = (a + b) / 2;
        if (share(await at(m), away) >= 0.5) b = m;
        else a = m;
      }
      return b;
    };
    const start = await edge(Math.max(0, find.start - step / 2), Math.min(mid, find.start + step / 2), before);
    const end = await edge(Math.min(duration, find.end + step / 2), Math.max(mid, find.end - step / 2), after);
    // Frames a tenth of a second apart across the edge, from without it to with it: how alike each is, and where its pixels are.
    // Only its own line's rows (and half a line round them): a line above or below fading on its own is another find.
    const lineTop = ((tight.y - area.y) / area.h) * ph;
    const lineBottom = ((tight.y + tight.h - area.y) / area.h) * ph;
    const pad = (lineBottom - lineTop) * 0.5;
    const r0 = Math.max(0, Math.floor(lineTop - pad));
    const r1 = Math.min(ph - 1, Math.ceil(lineBottom + pad));
    const band = (pix: Uint8ClampedArray) => pix.subarray(r0 * pw * 4, (r1 + 1) * pw * 4);
    const bandShare = (pix: Uint8ClampedArray, away: Uint8ClampedArray) => {
      const full = meanDiff(band(there), band(away));
      if (full < 4) return 1;
      return Math.min(1, Math.max(0, 1 - meanDiff(band(pix), band(there)) / full));
    };
    const ramp = async (from: number, dir: 1 | -1, away: Uint8ClampedArray) => {
      const full = presenceOf(band(there), band(away), pw, r1 - r0 + 1);
      const shares: number[] = [];
      const frames: Presence[] = [];
      // A second before the edge to a little past it; on while it is still coming (typed letters, a long move), up to a second more.
      for (let k = 0; k <= 24; k++) {
        if (k > 14 && !(shares[k - 1] < 0.8 && frames[k - 1].n > 0)) break;
        const pix = await at(from + dir * k * 0.1);
        shares.push(bandShare(pix, away));
        frames.push(presenceOf(band(pix), band(away), pw, r1 - r0 + 1));
      }
      const { motion, first } = motionSpan(shares, frames, full, 0.1);
      // Where the move began (coming in) or ended (going): a frame before the first in between, from where it is all gone.
      return { motion, edge: first < 0 ? null : from + dir * (first - 1) * 0.1 };
    };
    // From a second before the edge to just past it: a move is mostly before its halfway point.
    const into = await ramp(start - 1, 1, before);
    const away = await ramp(end + 1, -1, after);
    const comeIn = into.motion;
    const goOut = away.motion;
    return {
      start: Math.max(0, into.edge !== null ? Math.min(start, into.edge + 0.05) : start),
      end: Math.min(duration, away.edge !== null ? Math.max(end, away.edge - 0.05) : end),
      look: { box: tight, textColor: colours.text, bandColor: colours.band, in: comeIn, out: goOut, cover: ownBox ? 'band' : 'plate' },
    };
  };

  /**
   * A find's coming in watched frame by frame (`fps` a second), for Copy
   * animation: from a quarter second before it starts to when it has settled
   * (at most 2.2 s), each frame's text pixels — those of the text's own colour,
   * so a bar or a shape passing behind it is not taken for it — against the
   * frame with it all there. The spot watched is wide
   * and tall round its box, so a slide or a rise is seen from where it began.
   * Null when there is nothing to see (the text is not there, or the shot
   * changes under it).
   */
  const trace = async (find: ScreenFind, signal: AbortSignal, fps = 30): Promise<MotionTrace | null> => {
    const box = find.look?.box ?? find.box;
    const duration = video.duration || find.end + 1;
    const x0 = Math.max(0, box.x - box.w * 0.6);
    const y0 = Math.max(0, box.y - box.h * 1.6);
    const area: ShareBox = { x: x0, y: y0, w: Math.min(1, box.x + box.w * 1.6) - x0, h: Math.min(1, box.y + box.h * 2.6) - y0 };
    const pw = Math.max(16, Math.min(360, Math.round(area.w * video.videoWidth)));
    const ph = Math.max(8, Math.round((pw * area.h * video.videoHeight) / Math.max(1, area.w * video.videoWidth)));
    canvas.width = pw;
    canvas.height = ph;
    const at = async (t: number) => {
      if (signal.aborted) throw stopped();
      await seekVideo(video, Math.min(Math.max(0, t), duration - 0.01), signal);
      return grab(ctx, video, area, pw, ph);
    };
    const settled = Math.max(find.start + 0.1, Math.min(find.end - 0.05, find.start + Math.min(2.5, (find.end - find.start) * 0.6)));
    const there = await at(settled);
    const away = await at(Math.max(0, find.start - 0.25));
    const rgb = (hex: string | undefined): Rgb | null => (hex && /^#[0-9a-f]{6}$/i.test(hex) ? [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)] : null);
    const colour = rgb(find.look?.textColor);
    const plate = find.look?.cover === 'band' ? rgb(find.look.bandColor) : null;
    const own = {
      x0: Math.floor(((box.x - area.x) / area.w) * pw) - 2,
      y0: Math.floor(((box.y - area.y) / area.h) * ph) - 2,
      x1: Math.ceil(((box.x + box.w - area.x) / area.w) * pw) + 2,
      y1: Math.ceil(((box.y + box.h - area.y) / area.h) * ph) + 2,
    };
    const skip = colour ? otherInk(there, away, pw, ph, colour, plate, own) : null;
    const inked = colour ? inkOfText(there, away, pw, ph, colour, plate, skip) : null;
    // By its colour when its colour finds it in its own box; else by whatever changed.
    const byInk = Boolean(inked && inked.n >= 12 && inked.cx > own.x0 && inked.cx < own.x1 && inked.cy > own.y0 && inked.cy < own.y1);
    const full = byInk ? inked! : presenceOf(there, away, pw, ph);
    if (full.n < 4) return null;
    const step = 1 / fps;
    const frames = [];
    const last = Math.min(settled, find.start + 2.2);
    // How much it shows: how far each frame has changed from the shot, against the text all there (a half see-through text is half).
    const whole = meanDiff(there, away);
    for (let t = Math.max(0, find.start - 0.25); t <= last + 1e-6; t += step) {
      const pix = await at(t);
      if (byInk) {
        const ink = inkOfText(pix, away, pw, ph, colour!, plate, skip);
        // Under a twentieth of it is the shot's own light, not the text.
        frames.push(traceFrameOf(ink.n < full.n * 0.05 ? { ...ink, n: 0 } : ink, full, ink.n < full.n * 0.05 ? undefined : ink.n / full.n));
      } else frames.push(traceFrameOf(presenceOf(pix, away, pw, ph), full, whole > 2 ? meanDiff(pix, away) / whole : undefined));
    }
    return { step, frames, boxH: box.h, boxW: box.w, aspect, letters: Math.max(1, graphemes(find.text.replace(/\s+/g, '')).length) };
  };

  /** The picture of `box` (shares) at `t` as a JPEG data URL: the clean plate from just before a text. */
  const plate = async (box: ShareBox, t: number, signal: AbortSignal, maxWidth = 1280) => {
    const w = Math.max(8, Math.min(maxWidth, Math.round(box.w * video.videoWidth)));
    const h = Math.max(4, Math.round((w * box.h * video.videoHeight) / Math.max(1, box.w * video.videoWidth)));
    canvas.width = w;
    canvas.height = h;
    if (signal.aborted) throw stopped();
    await seekVideo(video, Math.max(0, t), signal);
    grab(ctx, video, box, w, h);
    return canvas.toDataURL('image/jpeg', 0.85);
  };

  /** The spot `box` (shares) at `t` as base64 JPEG for reading: at least 640 px across (small words drawn larger), at most 1280. */
  const spot = async (box: ShareBox, t: number, signal: AbortSignal) => {
    const own = box.w * video.videoWidth;
    const w = Math.round(Math.min(1280, Math.max(640, own)));
    const h = Math.max(8, Math.round((w * box.h * video.videoHeight) / Math.max(1, own)));
    canvas.width = w;
    canvas.height = h;
    if (signal.aborted) throw stopped();
    await seekVideo(video, Math.max(0, t), signal);
    ctx.imageSmoothingQuality = 'high';
    grab(ctx, video, box, w, h);
    return jpegBase64(canvas, 0.9);
  };

  /**
   * How long the words in `box` stay from `t`: the spot is looked at every
   * half second back and forward until two looks running are unlike it (the
   * words gone), up to `limit` seconds each way. Rough: the measuring sets the
   * edges to a tenth of a second after.
   */
  const follow = async (box: ShareBox, t: number, signal: AbortSignal, limit = 120) => {
    const duration = video.duration || t + 1;
    const w = Math.max(8, Math.min(240, Math.round(box.w * video.videoWidth)));
    const h = Math.max(4, Math.round((w * box.h * video.videoHeight) / Math.max(1, box.w * video.videoWidth)));
    canvas.width = w;
    canvas.height = h;
    const at = async (u: number) => {
      if (signal.aborted) throw stopped();
      await seekVideo(video, Math.min(Math.max(0, u), duration - 0.01), signal);
      return grab(ctx, video, box, w, h);
    };
    const there = new Uint8ClampedArray(await at(t));
    const edge = async (dir: 1 | -1) => {
      let last = t;
      let misses = 0;
      for (let k = 1; k <= limit * 2; k++) {
        const u = t + dir * k * 0.5;
        if (u < 0 || u > duration) return dir < 0 ? 0 : duration;
        if (meanDiff(await at(u), there) > 22) {
          if (++misses >= 2) break;
        } else {
          misses = 0;
          last = u;
        }
      }
      // Half way to the first look without it.
      return Math.min(duration, Math.max(0, last + dir * 0.25));
    };
    const start = await edge(-1);
    const end = await edge(1);
    return { start, end: Math.max(end, start + 0.2) };
  };

  const close = () => {
    video.removeAttribute('src');
    video.load();
  };
  return { measure, trace, plate, spot, follow, aspect, close };
};

export type Measurer = Awaited<ReturnType<typeof openMeasurer>>;

/** The words in one spot the user drew round, as read: boxes in shares of the spot. */
export const readScreenSpot = (image: string, signal?: AbortSignal) =>
  apiJson<{ frames: ReadText[][] }>('/screen-text/read', { body: { image, cols: 1, rows: 1, count: 1, spot: true }, signal }).then((r) => r.frames?.[0] ?? []);

/** Short on-screen texts translated, only on the user's Translate. */
export const translateScreenTexts = (texts: string[], language: string, signal?: AbortSignal) =>
  apiJson<{ texts: string[] }>('/screen-text/translate', { body: { texts, language }, signal }).then((r) => r.texts);

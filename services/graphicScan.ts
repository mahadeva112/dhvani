import { openHiddenVideo, readFps, seekVideo } from './personCutout';
import {
  awayKeys, boxArea, boxesAgree, colourGap, crop, drawnShare, findParts, findSparks, followPart, inkLines, inkOfText, linesFor, orderOf, otherInk, runFrom, settle, theirs, uncovered,
  type FoundPart, type Ink, type PartPose, type PxBox, type Raster, type Rgb, type Rivals,
} from './graphicParts';
import { easedMove, type CopyPart, type Graphic, type Move, type PartImage, type PartKey } from './graphicCopy';
import { bezierEase } from './comp/value';
import { facesFor } from './fontKinds';
import { graphemes } from './textOverlay';
import { boxOf, type ScreenFind, type ShareBox } from './screenText';

/*
 * Copy animation, reading a reference: one graphic's stretch of the video is
 * looked at frame by frame on this computer (nothing is uploaded), taken
 * apart (services/graphicParts.ts) and handed on as parts with their own
 * moves (services/graphicCopy.ts).
 */

/** The picture is looked at with about this many pixels: enough for a thin line, small enough to hold two hundred frames. */
const PIXELS = 230_400;
/** Looked at this long before the first text shows, and after the last has gone: a bar comes before its title. */
const LEAD = 1.5;
const TAIL = 1.2;

const newId = () => `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const hex = (c: ArrayLike<number>) => `#${[c[0], c[1], c[2]].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
const rgb = (s: string | undefined): Rgb | null => (s && /^#[0-9a-f]{6}$/i.test(s) ? [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)] : null);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface ScanSpot {
  /** The texts in it (measured), and when it is on. */
  finds: ScreenFind[];
  start: number;
  end: number;
  name: string;
  /** No text says when it is on: looked for further either side. */
  wide?: boolean;
}

/** How much a frame differs from another all over: a cut in the shot stands out. */
const shift = (a: Raster, b: Raster) => {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4 * 37) {
    sum += Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
    n++;
  }
  return sum / n;
};

export const openGraphicScanner = async (url: string) => {
  const video = await openHiddenVideo(url);
  const vw = video.videoWidth || 1280;
  const vh = video.videoHeight || 720;
  const k = Math.min(1, Math.sqrt(PIXELS / (vw * vh)));
  const w = Math.max(16, Math.round(vw * k));
  const h = Math.max(16, Math.round(vh * k));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  const duration = video.duration || 0;
  // Each of the reference's own frames once (every other one of a 50 or 60 a second video), read at its middle and timed at its start.
  const own = await readFps(video, 30);
  const rate = own > 31 ? own / 2 : own;

  /** The frame that starts at `t`. */
  const frameAt = async (t: number, signal: AbortSignal): Promise<Raster> => {
    if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
    await seekVideo(video, clamp(t + 0.5 / own, 0, Math.max(0, duration - 0.01)), signal);
    ctx.drawImage(video, 0, 0, w, h);
    return { w, h, data: ctx.getImageData(0, 0, w, h).data };
  };
  /** A spot of the frame shown now at the video's own size (at most 1600 across). */
  const closeUp = (b: PxBox) => {
    const x = (b.x0 / w) * vw;
    const y = (b.y0 / h) * vh;
    const bw = ((b.x1 - b.x0) / w) * vw;
    const bh = ((b.y1 - b.y0) / h) * vh;
    const s = Math.min(1, 1600 / Math.max(bw, bh));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bw * s));
    c.height = Math.max(1, Math.round(bh * s));
    const cc = c.getContext('2d', { willReadFrequently: true })!;
    cc.drawImage(video, x, y, bw, bh, 0, 0, c.width, c.height);
    return { raster: { w: c.width, h: c.height, data: cc.getImageData(0, 0, c.width, c.height).data } as Raster, px: c.width / (b.x1 - b.x0), py: c.height / (b.y1 - b.y0) };
  };

  /** A flat part's edges to a fraction of a pixel, from the video's own size. */
  const sharpen = (p: FoundPart): PxBox => {
    const g: PxBox = { x0: Math.max(0, p.box.x0 - 3), y0: Math.max(0, p.box.y0 - 3), x1: Math.min(w, p.box.x1 + 3), y1: Math.min(h, p.box.y1 + 3) };
    const { raster: r, px, py } = closeUp(g);
    const cols = new Float32Array(r.w);
    const rows = new Float32Array(r.h);
    for (let y = 0; y < r.h; y++)
      for (let x = 0; x < r.w; x++) {
        const i = (y * r.w + x) * 4;
        if (Math.abs(r.data[i] - p.color[0]) + Math.abs(r.data[i + 1] - p.color[1]) + Math.abs(r.data[i + 2] - p.color[2]) <= 80) {
          cols[x]++;
          rows[y]++;
        }
      }
    // A box's edge is full from the first column of it; a round one's only a few pixels.
    const need = p.form === 'rect' || p.form === 'frame' ? 0.4 : 0.03;
    const most = (v: Float32Array) => v.reduce((a, b) => Math.max(a, b), 0);
    const ends = (v: Float32Array) => {
      const least = Math.max(1, most(v) * need);
      let a = 0;
      let b = v.length - 1;
      while (a < b && v[a] < least) a++;
      while (b > a && v[b] < least) b--;
      return [a, b + 1];
    };
    const [x0, x1] = ends(cols);
    const [y0, y1] = ends(rows);
    const out = { x0: g.x0 + x0 / px, y0: g.y0 + y0 / py, x1: g.x0 + x1 / px, y1: g.y0 + y1 / py };
    // Only a finer reading of the same box: anything further off is something else of its colour.
    const near = (a: number, b: number) => Math.abs(a - b) <= 2.5;
    return { x0: near(out.x0, p.box.x0) ? out.x0 : p.box.x0, y0: near(out.y0, p.box.y0) ? out.y0 : p.box.y0, x1: near(out.x1, p.box.x1) ? out.x1 : p.box.x1, y1: near(out.y1, p.box.y1) ? out.y1 : p.box.y1 };
  };

  /** A logo or a picture cut out of the frame shown now: clear round its shape, and off the flat colour it stands on. */
  const cutOut = (p: FoundPart, on: FoundPart | null): PartImage | null => {
    const g: PxBox = { x0: Math.max(0, p.box.x0 - 1), y0: Math.max(0, p.box.y0 - 1), x1: Math.min(w, p.box.x1 + 1), y1: Math.min(h, p.box.y1 + 1) };
    const { raster: r } = closeUp(g);
    const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : p.mask[y * w + x]);
    const out = document.createElement('canvas');
    out.width = r.w;
    out.height = r.h;
    const octx = out.getContext('2d')!;
    const img = octx.createImageData(r.w, r.h);
    for (let y = 0; y < r.h; y++)
      for (let x = 0; x < r.w; x++) {
        const i = (y * r.w + x) * 4;
        // The coarse shape, smoothly read.
        const u = g.x0 + ((x + 0.5) / r.w) * (g.x1 - g.x0) - 0.5;
        const v = g.y0 + ((y + 0.5) / r.h) * (g.y1 - g.y0) - 0.5;
        const ux = Math.floor(u);
        const vy = Math.floor(v);
        const fx = u - ux;
        const fy = v - vy;
        const inside = (at(ux, vy) * (1 - fx) + at(ux + 1, vy) * fx) * (1 - fy) + (at(ux, vy + 1) * (1 - fx) + at(ux + 1, vy + 1) * fx) * fy;
        let a = clamp((inside - 0.25) * 2, 0, 1);
        let c = [r.data[i], r.data[i + 1], r.data[i + 2]];
        if (on) {
          // On one colour: how far each pixel has gone from it says how much of the logo it is, and its own colour comes back whole.
          let near = 0;
          for (let dy = -1; dy <= 2; dy++) for (let dx = -1; dx <= 2; dx++) near = Math.max(near, at(ux + dx, vy + dy));
          const gap = Math.abs(c[0] - on.color[0]) + Math.abs(c[1] - on.color[1]) + Math.abs(c[2] - on.color[2]);
          const all = Math.max(60, colourGap(p.color, on.color));
          a = near ? clamp((gap - all * 0.08) / (all * 0.8), 0, 1) : 0;
          if (a > 0.05 && a < 1) c = c.map((q, n) => clamp((q - on.color[n] * (1 - a)) / a, 0, 255));
        }
        img.data[i] = c[0];
        img.data[i + 1] = c[1];
        img.data[i + 2] = c[2];
        img.data[i + 3] = Math.round(a * 255);
      }
    octx.putImageData(img, 0, 0);
    return keepable(out);
  };

  const close = () => {
    video.removeAttribute('src');
    video.load();
  };

  /**
   * A graphic taken apart: its settled frame, its parts, and each one's way in
   * and out followed at 30 frames a second. `drawn`: spots the user drew round
   * something that was missed. `known`: what the first look made (its parts
   * stay; only the drawn spots' are added).
   */
  const scan = async (spot: ScanSpot, opts: { signal: AbortSignal; onProgress?: (share: number) => void; drawn?: ShareBox[]; known?: Graphic }): Promise<Graphic> => {
    const { signal, onProgress, drawn = [], known } = opts;
    const texts = spot.finds.filter((f) => f.text.trim());
    const first = Math.min(spot.start, ...texts.map((f) => f.start));
    const last = Math.max(spot.end, ...texts.map((f) => f.end));
    // While everything is up and at rest.
    const allIn = Math.max(first, ...texts.map((f) => f.start));
    const oneOut = Math.min(last, ...texts.map((f) => f.end));
    let holdA = allIn + Math.min(1.1, (oneOut - allIn) * 0.35);
    let holdB = oneOut - Math.min(0.5, (oneOut - allIn) * 0.2);
    if (holdB - holdA < 0.15) {
      const m = (Math.max(first, allIn) + Math.max(allIn, oneOut)) / 2;
      holdA = m - 0.1;
      holdB = m + 0.1;
    }
    holdA = Math.round(holdA * rate) / rate;
    holdB = Math.max(holdA + 2 / rate, Math.round(holdB * rate) / rate);
    const inFrom = Math.max(0, first - (spot.wide ? 3 : LEAD));
    const outTo = Math.min(duration, last + (spot.wide ? 3 : TAIL));
    const inTimes: number[] = [];
    for (let t = holdA; t >= inFrom - 1e-6; t -= 1 / rate) inTimes.push(t);
    const outTimes: number[] = [];
    for (let t = holdB; t <= outTo + 1e-6; t += 1 / rate) outTimes.push(t);
    const holdTimes = Array.from({ length: 7 }, (_, i) => holdA + ((holdB - holdA) * i) / 6);
    const total = inTimes.length + outTimes.length + holdTimes.length;
    let done = 0;
    const read = async (times: number[]) => {
      const list: Raster[] = [];
      for (const t of times) {
        list.push(await frameAt(t, signal));
        onProgress?.(Math.min(0.9, (++done / total) * 0.9));
      }
      return list;
    };
    // Read forward in time (seeking back is slow), then turned round.
    const inFrames = (await read([...inTimes].reverse())).reverse();
    const hold = await read(holdTimes);
    const outFrames = await read(outTimes);

    const { still, stable, moved } = settle(hold);
    // The shot before it, on this side of any cut; and whether the graphic was there from the cut (or the video's start) on.
    const cutIn = inFrames.findIndex((f, i) => i > 0 && shift(f, inFrames[i - 1]) > 90);
    const cutOut2 = outFrames.findIndex((f, i) => i > 0 && shift(f, outFrames[i - 1]) > 90);
    const inShot = cutIn > 0 ? inFrames.slice(0, cutIn) : inFrames;
    const outShot = cutOut2 > 0 ? outFrames.slice(0, cutOut2) : outFrames;
    const before = first > 0.1 ? inFrames[inFrames.length - 1] : null;
    const after = last < duration - 0.1 ? outFrames[outFrames.length - 1] : null;
    if (!before && !after) throw new Error('It is there for the whole video, so there is no telling it from the shot.');
    const clean = before ? inShot[inShot.length - 1] : null;
    const cleanOut = after ? outShot[outShot.length - 1] : clean;

    const px = (b: ShareBox): PxBox => ({ x0: Math.max(0, Math.floor(b.x * w)), y0: Math.max(0, Math.floor(b.y * h)), x1: Math.min(w, Math.ceil((b.x + b.w) * w)), y1: Math.min(h, Math.ceil((b.y + b.h) * h)) });
    const share = (b: PxBox): ShareBox => ({ x: b.x0 / w, y: b.y0 / h, w: (b.x1 - b.x0) / w, h: (b.y1 - b.y0) / h });
    /** Each text's own line of ink in the settled frame: read coarsely, two lines' boxes run into each other. */
    const coarse = texts.map((f) => px(f.look?.box ?? boxOf(f)));
    const textBoxes = texts.map((find, i) => ({ find, box: coarse[i] }));
    const single = texts.map((f, i) => i).filter((i) => !texts[i].text.includes('\n') && rgb(texts[i].look?.textColor));
    // Texts near one another are sorted out together.
    const near = (a: PxBox, b: PxBox) => a.x0 < b.x1 && b.x0 < a.x1 && Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1) < h * 0.05;
    for (const left = new Set(single); left.size; ) {
      const [seed] = left;
      const group = [seed];
      left.delete(seed);
      for (let k = 0; k < group.length; k++) for (const j of [...left]) if (near(coarse[group[k]], coarse[j])) (group.push(j), left.delete(j));
      const boxes = group.map((i) => coarse[i]);
      const tall = Math.max(...boxes.map((b) => b.y1 - b.y0));
      const spotBox: PxBox = {
        x0: Math.max(0, Math.min(...boxes.map((b) => b.x0)) - 3),
        y0: Math.max(0, Math.round(Math.min(...boxes.map((b) => b.y0)) - tall * 0.6)),
        x1: Math.min(w, Math.max(...boxes.map((b) => b.x1)) + Math.round(w * 0.03)),
        y1: Math.min(h, Math.round(Math.max(...boxes.map((b) => b.y1)) + tall * 0.8)),
      };
      const f = texts[group[0]];
      const inside = crop(still, spotBox);
      const lines = inkLines(inside.data, inside.w, inside.h, rgb(f.look?.textColor)!, rgb(f.look?.bandColor), Math.max(1, Math.round(h * 0.004))).map((l) => ({ x0: l.x0 + spotBox.x0, x1: l.x1 + spotBox.x0, y0: l.y0 + spotBox.y0, y1: l.y1 + spotBox.y0 }));
      const got = linesFor(group.map((i) => ({ box: px(texts[i].box), letters: graphemes(texts[i].text).length })), lines);
      group.forEach((i, n) => {
        const l = got[n];
        if (l) textBoxes[i].box = { x0: Math.max(0, l.x0 - 1), y0: l.y0, x1: Math.min(w, l.x1 + 1), y1: l.y1 };
      });
    }
    let found: FoundPart[] = [];
    if (known || drawn.length) {
      for (const d of drawn) {
        const only = px(d);
        const got = findParts({ still, stable, moved, before, after, texts: textBoxes, only }).filter((p) => boxArea(p.box) > 0);
        found.push(...got);
      }
      // What is already a layer is not added twice.
      const old = (known?.parts ?? []).filter((p) => p.kind !== 'text').map((p) => px(p.box));
      found = found.filter((p) => !old.some((b) => boxesAgree(b, p.box) > 0.7));
      if (!found.length) throw new Error('Nothing that comes in was found in that box. Draw it a little wider round the thing.');
    } else found = findParts({ still, stable, moved, before, after, texts: textBoxes });

    await seekVideo(video, (holdA + holdB) / 2, signal);
    const fine = new Map(found.map((p) => [p, p.form === 'picture' ? p.box : sharpen(p)]));
    /** Pixels of other parts (and texts) of nearly this colour: never taken for this one. */
    const others = (p: FoundPart): Rivals | null => {
      const at = new Uint8Array(w * h);
      const colors: Rgb[] = [];
      for (const o of found) {
        if (o === p || colourGap(o.color, p.color) > 120) continue;
        colors.push(o.color);
        for (let q = 0; q < at.length; q++) if (o.mask[q] && !p.mask[q]) at[q] = colors.length;
      }
      for (const t of textBoxes) {
        const c = rgb(t.find.look?.textColor);
        if (!c || colourGap(c, p.color) > 120) continue;
        colors.push(c);
        for (let y = Math.max(0, t.box.y0 - 1); y < Math.min(h, t.box.y1 + 1); y++) for (let x = Math.max(0, t.box.x0 - 1); x < Math.min(w, t.box.x1 + 1); x++) if (!p.mask[y * w + x]) at[y * w + x] = colors.length;
      }
      return colors.length ? { at, colors } : null;
    };

    const parts: CopyPart[] = [];
    const count = new Map<string, number>();
    const named = (name: string) => {
      const n = (count.get(name) ?? (known?.parts.filter((p) => p.name.replace(/ \d+$/, '') === name).length ?? 0)) + 1;
      count.set(name, n);
      return n > 1 ? `${name} ${n}` : name;
    };
    /** Keys (frames away from the settled one) as a move in the reference's time. */
    const moveOf = (keys: { k: number; x: number; y: number; sx: number; sy: number; o: number; r?: number; d?: number }[], dir: 'in' | 'out'): Move | null => {
      if (keys.length < 2) return null;
      const list: PartKey[] = keys.map(({ k: n, ...key }) => ({ t: dir === 'in' ? holdA - n / rate : holdB + n / rate, ...key }));
      if (dir === 'in') list.reverse();
      return easedMove(list);
    };
    const goneAt = (poses: PartPose[]) => {
      const g = poses.findIndex((p) => p.alpha <= 0);
      return g < 0 ? null : g;
    };

    for (const p of found) {
      const not = others(p);
      const line = p.form === 'ring' || p.form === 'frame';
      const track = p.form === 'picture' ? ofOneColour(p, still) : p;
      let inPoses = followPart(inShot, track, clean, not);
      let outPoses = followPart(outShot, track, cleanOut, not);
      let full = track.box;
      if (p.form === 'rect') {
        // Whichever way shows more of it says how long it is; the other way is put right by the same end.
        const a = uncovered(inPoses, full);
        const b = uncovered(outPoses, full);
        full = { x0: Math.min(a.full.x0, b.full.x0), y0: Math.min(a.full.y0, b.full.y0), x1: Math.max(a.full.x1, b.full.x1), y1: Math.max(a.full.y1, b.full.y1) };
        const longer = (poses: PartPose[], got: PxBox) =>
          poses.map((q) => {
            const r = { ...q };
            for (const [lo, hi] of [['x0', 'x1'], ['y0', 'y1']] as const) {
              const was = got[hi] - got[lo];
              if (full[hi] - full[lo] <= was + 1 || Math.abs(q[hi] - q[lo] - was) > 2.5) continue;
              if (full[lo] < got[lo]) r[lo] = r[hi] - (full[hi] - full[lo]);
              else r[hi] = r[lo] + (full[hi] - full[lo]);
            }
            return r;
          });
        inPoses = longer(a.poses, a.full);
        outPoses = longer(b.poses, b.full);
      }
      let inKeys: Parameters<typeof moveOf>[0] = awayKeys(inPoses, full, w, h);
      let outKeys: Parameters<typeof moveOf>[0] = awayKeys(outPoses, full, w, h);
      let inGone = goneAt(inPoses);
      let outGone = goneAt(outPoses);
      let drawFrom: number | undefined;
      if (line) {
        // A line that draws itself: some of it there, in its place, frame after frame.
        const drawing = (frames: Raster[]) => {
          const shares = frames.map((f) => drawnShare(f, p));
          const whole = Math.max(0.5, shares[0].share);
          const list = shares.map((s) => ({ ...s, share: Math.min(1, s.share / whole) }));
          const gone = list.findIndex((s) => s.share < 0.06);
          const part = list.slice(0, gone < 0 ? list.length : gone).filter((s) => s.share > 0.08 && s.share < 0.92);
          return part.length >= 2 ? { list, gone, from: part[Math.floor(part.length / 2)].from } : null;
        };
        const a = drawing(inShot);
        const b = drawing(outShot);
        const keysOf = (d: NonNullable<typeof a>) => {
          const end = d.gone < 0 ? d.list.length - 1 : d.gone;
          const full1 = Math.max(0, d.list.findIndex((s) => s.share < 0.97) - 1);
          return d.list.slice(full1, end + 1).map((s, i) => ({ k: full1 + i, x: 0, y: 0, sx: 1, sy: 1, o: 1, d: i === 0 ? 1 : full1 + i === d.gone ? 0 : s.share }));
        };
        if (a) {
          inKeys = keysOf(a);
          inGone = a.gone < 0 ? null : a.gone;
          drawFrom = a.from;
        }
        if (b) {
          outKeys = keysOf(b);
          outGone = b.gone < 0 ? null : b.gone;
          drawFrom ??= b.from;
        }
      }
      if (p.form === 'picture') {
        inKeys = withTurn(inKeys, inShot, track, not);
        outKeys = withTurn(outKeys, outShot, track, not);
      }
      const moveIn = moveOf(inKeys, 'in');
      const moveOut = moveOf(outKeys, 'out');
      // The shot's own light changing comes slowly and is never quite gone; a graphic comes in and goes in a moment.
      const slow = (m: Move | null) => m !== null && m.keys[m.keys.length - 1].t - m.keys[0].t > 1.7;
      if (!known && ((inGone === null && clean && inShot.length === inFrames.length) || (outGone === null && cleanOut && outShot.length === outFrames.length) || slow(moveIn) || slow(moveOut))) continue;
      const from = moveIn ? moveIn.keys[0].t : inGone !== null ? holdA - (inGone - 1) / rate : inShot.length < inFrames.length ? holdA - (inShot.length - 1) / rate : inFrom;
      const to = moveOut ? moveOut.keys[moveOut.keys.length - 1].t : outGone !== null ? holdB + (outGone - 1) / rate : outShot.length < outFrames.length ? holdB + (outShot.length - 1) / rate : outTo;
      const f = fine.get(p)!;
      // The finer edge where nothing covered it, the uncovered one where something did.
      const box: PxBox = p.form === 'rect' ? { x0: full.x0 < p.box.x0 ? full.x0 : f.x0, y0: full.y0 < p.box.y0 ? full.y0 : f.y0, x1: full.x1 > p.box.x1 ? full.x1 : f.x1, y1: full.y1 > p.box.y1 ? full.y1 : f.y1 } : f;
      const bw = box.x1 - box.x0;
      const bh = box.y1 - box.y0;
      const on = found.filter((o) => (o.form === 'rect' || o.form === 'ellipse') && o !== p && o.box.x0 <= p.box.x0 + 1 && o.box.y0 <= p.box.y0 + 1 && o.box.x1 >= p.box.x1 - 1 && o.box.y1 >= p.box.y1 - 1).sort((a, b) => boxArea(a.box) - boxArea(b.box))[0] ?? null;
      const image = p.form === 'picture' ? cutOut(p, on) : null;
      if (p.form === 'picture' && !image) continue;
      const holdsText = textBoxes.some(({ box: t }) => t.x0 >= box.x0 - 2 && t.x1 <= box.x1 + 2 && t.y0 >= box.y0 - 2 && t.y1 <= box.y1 + 2);
      const name =
        p.form === 'rect' ? (Math.max(bw / bh, bh / bw) > 12 || Math.min(bw, bh) < 5 ? 'Line' : holdsText || bw > bh * 3 ? 'Bar' : 'Box')
        : p.form === 'ellipse' ? (Math.abs(bw / bh - 1) < 0.12 ? 'Disc' : 'Oval')
        : p.form === 'ring' ? 'Ring'
        : p.form === 'frame' ? 'Frame'
        : boxArea(p.box) < w * h * 0.03 ? 'Logo' : 'Picture';
      parts.push({
        id: newId(),
        name: named(name),
        kind: p.form === 'picture' ? 'picture' : 'shape',
        form: p.form,
        box: p.form === 'picture' ? share({ x0: Math.max(0, p.box.x0 - 1), y0: Math.max(0, p.box.y0 - 1), x1: Math.min(w, p.box.x1 + 1), y1: Math.min(h, p.box.y1 + 1) }) : share(box),
        color: hex(p.color),
        ...(p.round ? { round: p.round / h } : {}),
        ...(p.stroke ? { stroke: p.stroke / h } : {}),
        ...(image ? { image } : {}),
        in: moveIn,
        out: moveOut,
        from,
        to: Math.max(from + 0.05, to),
        ...(drawFrom !== undefined ? { drawFrom } : {}),
        z: p.z,
        fit: line ? drawnFit(inShot, p, moveIn, holdA, rate) : Math.min(p.form === 'picture' ? 95 : 99, seenFit(inPoses, outPoses, full, moveIn, moveOut, holdA, holdB, w, h, rate)),
        edit: {},
      });
    }

    if (!known) {
      const sparks = findSparks(hold, still, before);
      if (sparks) {
        const on = (frames: Raster[], from: number, dir: 1 | -1) => {
          // Till when some of them are still about.
          const b = sparks.box;
          let i = 0;
          for (; i < frames.length; i += 3) {
            let n = 0;
            for (let y = Math.max(0, b.y0); y < Math.min(h, b.y1); y++) for (let x = Math.max(0, b.x0); x < Math.min(w, b.x1); x++) {
              const q = (y * w + x) * 4;
              const d = frames[i].data;
              if (Math.abs(d[q] - sparks.color[0]) + Math.abs(d[q + 1] - sparks.color[1]) + Math.abs(d[q + 2] - sparks.color[2]) < 90 && Math.abs(d[q] - still.data[q]) + Math.abs(d[q + 1] - still.data[q + 1]) + Math.abs(d[q + 2] - still.data[q + 2]) > 60) n++;
            }
            if (n < 6) break;
          }
          return from + (dir * i) / rate;
        };
        const life = 1.4;
        const from = on(inShot, holdA, -1);
        const to = on(outShot, holdB, 1);
        parts.push({
          id: newId(), name: named('Particles'), kind: 'effect', form: 'sparks', box: share(sparks.box), color: hex(sparks.color),
          sparks: { rate: clamp(sparks.count / life, 2, 200), life, size: sparks.size / h, rise: (sparks.box.y1 - sparks.box.y0) / h },
          in: null, out: { keys: [{ t: to - 0.25, x: 0, y: 0, sx: 1, sy: 1, o: 1 }, { t: to, x: 0, y: 0, sx: 1, sy: 1, o: 0 }] },
          // Drawn again from their colour, number and size: alike, never the same dots.
          from, to: Math.max(from + 0.3, to), z: found.length, fit: 70, edit: {},
        });
      }
      onProgress?.(0.93);

      // The texts, each by its own ink.
      const bySize = [...textBoxes].sort((a, b) => b.box.y1 - b.box.y0 - (a.box.y1 - a.box.y0));
      textBoxes.forEach(({ find, box }, n) => {
        const plate = found.filter((o) => (o.form === 'rect' || o.form === 'ellipse') && o.box.x0 <= box.x0 + 2 && o.box.x1 >= box.x1 - 2 && o.box.y0 <= box.y0 + 2 && o.box.y1 >= box.y1 - 2).sort((a, b) => boxArea(a.box) - boxArea(b.box))[0];
        const band = plate?.color ?? (find.look?.cover === 'band' ? rgb(find.look.bandColor) : null);
        const color = rgb(find.look?.textColor) ?? [255, 255, 255];
        const bw = box.x1 - box.x0;
        const bh = box.y1 - box.y0;
        const area: PxBox = { x0: Math.max(0, Math.round(box.x0 - bw * 0.5)), y0: Math.max(0, Math.round(box.y0 - bh * 1.8)), x1: Math.min(w, Math.round(box.x1 + bw * 0.5)), y1: Math.min(h, Math.round(box.y1 + bh * 1.8)) };
        const aw = area.x1 - area.x0;
        const ah = area.y1 - area.y0;
        const cleanSpot = clean ? crop(clean, area).data : null;
        const cleanSpotOut = cleanOut ? crop(cleanOut, area).data : null;
        const there = crop(still, area).data;
        const own = { x0: box.x0 - area.x0 - 2, y0: box.y0 - area.y0 - 2, x1: box.x1 - area.x0 + 2, y1: box.y1 - area.y0 + 2 };
        const skip = otherInk(there, cleanSpot, aw, ah, color, band, own);
        // Its settled ink is all in its own box.
        const outside = skip.slice();
        for (let y = 0; y < ah; y++) for (let x = 0; x < aw; x++) if (x < own.x0 || x >= own.x1 || y < own.y0 || y >= own.y1) outside[y * aw + x] = 1;
        const full = inkOfText(there, cleanSpot, aw, ah, color, band, outside);
        const words = find.text.trim();
        const letters = Math.max(1, graphemes(words.replace(/\s+/g, '')).length);
        const lengths = words.split(/\s+/).map((q) => graphemes(q).length);
        const inkOf = (frames: Raster[], away: Uint8ClampedArray | null, a = 0, b = aw) => frames.map((f) => inkOfText(crop(f, area).data, away, aw, ah, color, band, skip, a, b));
        const inInk = inkOf(inShot, cleanSpot);
        const order = full.n >= 6 ? orderOf([...inInk].reverse(), full, 1 / rate, letters, lengths) : { by: 'whole' as const, step: 0 };
        const width = full.x1 - full.x0 + 1;
        // One at a time: its first word, or first two letters, say how each one moves.
        const share1 = order.by === 'word' ? lengths[0] / Math.max(1, lengths.reduce((q, r) => q + r, 0) + lengths.length - 1) : Math.min(1, 2 / letters);
        const upTo = order.by === 'whole' ? aw : Math.min(aw, Math.ceil(full.x0 + width * share1));
        const unitFull = order.by === 'whole' ? full : inkOfText(there, cleanSpot, aw, ah, color, band, outside, Math.max(0, full.x0 - 1), upTo);
        const unitIn = order.by === 'whole' ? inInk : inkOf(inShot, cleanSpot, Math.max(0, full.x0 - 1), upTo);
        let inMove = full.n >= 6 ? moveOf(inkKeys(unitIn, unitFull, w, h, order.by !== 'whole'), 'in') : null;
        const outMove = full.n >= 6 ? moveOf(inkKeys(inkOf(outShot, cleanSpotOut), full, w, h), 'out') : null;
        if (inMove && order.by === 'letter' && inMove.keys.length >= 2 && letters > 1) {
          // Two letters were watched together: one of them takes a step less.
          const a = inMove.keys[0].t;
          const b = inMove.keys[inMove.keys.length - 1].t;
          const less = Math.max(0.3, (b - a - order.step) / Math.max(1e-3, b - a));
          inMove = { ...inMove, keys: inMove.keys.map((q) => ({ ...q, t: a + (q.t - a) * less })) };
        }
        const seen = inInk.findIndex((q) => q.n < full.n * 0.05);
        const from = inMove ? inMove.keys[0].t : seen > 0 ? holdA - (seen - 1) / rate : find.start;
        const set = faceOf(words, color, band, find, box);
        const mid = (box.x0 + box.x1) / 2;
        const over = plate ? (plate.box.x0 + plate.box.x1) / 2 : w / 2;
        const even = Math.abs(mid - over) < w * 0.012 || Math.abs(mid - w / 2) < w * 0.012;
        parts.push({
          id: newId(),
          name: named(find === bySize[0]?.find ? 'Title' : bySize[1]?.find === find ? 'Second line' : 'Text'),
          kind: 'text',
          form: 'text',
          box: share(set.box),
          color: hex(set.tone),
          text: words,
          find: find.id,
          face: set.face,
          letter: set.letter,
          base: set.base,
          align: even ? 'center' : 'left',
          ...(order.by !== 'whole' ? { order } : {}),
          in: inMove,
          out: outMove,
          from,
          to: Math.max(from + 0.1, outMove ? outMove.keys[outMove.keys.length - 1].t : find.end),
          z: found.length + 1 + n,
          fit: Math.min(99, inkFit(unitIn, unitFull, inMove, holdA, w, h, rate)),
          edit: {},
        });
      });
    }

    /** The face, weight and size a text is set in, told from its shape: how wide for its height, and how heavy. */
    function faceOf(words: string, color: Rgb, band: Rgb | null, find: ScreenFind, coarse: PxBox) {
      const g: PxBox = { x0: Math.max(0, coarse.x0 - 3), y0: Math.max(0, coarse.y0 - 3), x1: Math.min(w, coarse.x1 + 3), y1: Math.min(h, coarse.y1 + 3) };
      const { raster: r, px: sx, py: sy } = closeUp(g);
      const bg = band ?? rgb(find.look?.bandColor);
      const ink = inkOfText(r.data, null, r.w, r.h, color, bg);
      const good = ink.n > 20 && ink.x1 > ink.x0 && ink.y1 > ink.y0;
      if (good && !words.includes('\n')) {
        // This line alone, to the very edge of its ink.
        const [a, b] = runFrom(ink.rows, Math.round(((coarse.y0 + coarse.y1) / 2 - g.y0) * sy), Math.max(1, Math.round((coarse.y1 - coarse.y0) * sy * 0.06)));
        const [c, d] = [ink.cols.findIndex((v) => v > 0.6), ink.cols.length - 1 - [...ink.cols].reverse().findIndex((v) => v > 0.6)];
        Object.assign(ink, { y0: a, y1: b, x0: Math.max(0, c), x1: Math.max(c + 1, d) });
      }
      const box: PxBox = good ? { x0: g.x0 + ink.x0 / sx, y0: g.y0 + ink.y0 / sy, x1: g.x0 + (ink.x1 + 1) / sx, y1: g.y0 + (ink.y1 + 1) / sy } : coarse;
      // Its true colour: the thick of the strokes, not the soft edges.
      let tone = color;
      if (good && bg) {
        const far: { d: number; c: Rgb }[] = [];
        for (let i = 0; i < r.data.length; i += 4) {
          const c: Rgb = [r.data[i], r.data[i + 1], r.data[i + 2]];
          if (colourGap(c, color) < 90) far.push({ d: colourGap(c, bg), c });
        }
        far.sort((a, b) => b.d - a.d);
        const top = far.slice(0, Math.max(6, Math.round(far.length * 0.2)));
        if (top.length >= 6) tone = [0, 1, 2].map((q) => top.reduce((m, v) => m + v.c[q], 0) / top.length) as Rgb;
        const inked = inkOfText(r.data, null, r.w, r.h, tone, bg);
        if (inked.n > 20) ink.n = inked.n;
      }
      const iw = good ? ink.x1 - ink.x0 + 1 : (coarse.x1 - coarse.x0) * sx;
      const ih = good ? ink.y1 - ink.y0 + 1 : (coarse.y1 - coarse.y0) * sy;
      // The ink itself on a small grid: whose letters lie on it best is the face.
      const GW = 200;
      const GH = 28;
      const seen = new Float32Array(GW * GH);
      if (good) {
        const bgs = bg ?? [0, 0, 0];
        const all = Math.max(40, colourGap(tone, bgs as Rgb));
        const n = new Float32Array(GW * GH);
        for (let y = ink.y0; y <= ink.y1; y++)
          for (let x = ink.x0; x <= ink.x1; x++) {
            const i = (y * r.w + x) * 4;
            const g2 = Math.min(GH - 1, Math.floor(((y - ink.y0) / ih) * GH)) * GW + Math.min(GW - 1, Math.floor(((x - ink.x0) / iw) * GW));
            seen[g2] += clamp((Math.abs(r.data[i] - bgs[0]) + Math.abs(r.data[i + 1] - bgs[1]) + Math.abs(r.data[i + 2] - bgs[2])) / all, 0, 1);
            n[g2]++;
          }
        for (let q = 0; q < seen.length; q++) seen[q] = n[q] ? seen[q] / n[q] : 0;
      }
      const test = document.createElement('canvas');
      const tc = test.getContext('2d', { willReadFrequently: true })!;
      const lines = words.split('\n');
      const longest = [...lines].sort((a, b) => b.length - a.length)[0];
      let best: { cost: number; face: NonNullable<CopyPart['face']>; up: number; down: number } | null = null;
      const faces = facesFor(words);
      for (const f of faces.length ? faces : [{ kind: 'sans' as const, font: 'Segoe UI' }])
        for (const weight of [400, 600, 800]) {
          const cssAt = (size: number) => `${'italic' in f && f.italic ? 'italic ' : ''}${weight} ${size}px "${f.font}"`;
          tc.font = cssAt(80);
          const first = tc.measureText(longest);
          // Drawn as tall as it is seen, so soft edges weigh the same.
          const at = clamp((80 * ih) / lines.length / Math.max(1, first.actualBoundingBoxAscent + first.actualBoundingBoxDescent), 8, 200);
          const css = cssAt(at);
          tc.font = css;
          const m = tc.measureText(longest);
          const up = m.actualBoundingBoxAscent;
          const down = m.actualBoundingBoxDescent;
          const tall = Math.max(1, up + down);
          const across = Math.max(1, m.actualBoundingBoxLeft + m.actualBoundingBoxRight);
          test.width = Math.min(1600, Math.ceil(across));
          test.height = Math.ceil(tall);
          tc.font = css;
          tc.fillText(longest, m.actualBoundingBoxLeft, up);
          const d = tc.getImageData(0, 0, test.width, test.height).data;
          let miss = 0;
          if (good) {
            const made = new Float32Array(GW * GH);
            const n = new Float32Array(GW * GH);
            for (let y = 0; y < test.height; y++)
              for (let x = 0; x < test.width; x++) {
                const g2 = Math.min(GH - 1, Math.floor((y / test.height) * GH)) * GW + Math.min(GW - 1, Math.floor((x / test.width) * GW));
                made[g2] += d[(y * test.width + x) * 4 + 3] / 255;
                n[g2]++;
              }
            for (let q = 0; q < made.length; q++) miss += Math.abs((n[q] ? made[q] / n[q] : 0) - seen[q]);
            miss /= GW * GH;
          }
          const cost = 1.2 * Math.abs(Math.log(across / tall / (iw / (ih / lines.length)))) + 3 * miss;
          if (!best || cost < best.cost - 1e-6) best = { cost, face: { kind: f.kind, font: f.font, weight, ...('italic' in f && f.italic ? { italic: true } : {}) }, up: up / at, down: down / at };
        }
      const lineH = (box.y1 - box.y0) / lines.length;
      const letter = lineH / Math.max(0.2, best!.up + best!.down);
      return { box, tone, face: best!.face, letter: letter / h, base: (box.y0 + best!.up * letter) / h };
    }

    const all = known ? known.parts : [];
    if (!parts.length && !all.length) throw new Error('Nothing of a graphic was found there.');
    if (known) {
      // Added to what is there, on the same clock, over it.
      const top = Math.max(0, ...all.map((p) => p.z));
      const added = parts.map((p, i) => shiftPart({ ...p, z: p.kind === 'shape' && boxArea(px(p.box)) > w * h * 0.08 ? -1 - i : top + 1 + i }, -known.start));
      return { ...known, parts: [...all, ...added] };
    }
    const start = Math.min(...parts.map((p) => p.from));
    const end = Math.max(...parts.map((p) => p.to));
    onProgress?.(1);
    return { id: newId(), name: spot.name, start, end, aspect: vw / vh, parts: parts.map((p) => shiftPart(p, -start)), words: {} };
  };

  return { scan, close, aspect: vw / vh };
};

/** A picture as a small see-through WebP that a project can carry; smaller until it is. */
export const keepable = (canvas: HTMLCanvasElement, most = 180_000): PartImage | null => {
  for (let side = 720; side >= 60; side = Math.round(side * 0.72)) {
    const s = Math.min(1, side / Math.max(canvas.width, canvas.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(canvas.width * s));
    c.height = Math.max(1, Math.round(canvas.height * s));
    const cc = c.getContext('2d')!;
    cc.imageSmoothingQuality = 'high';
    cc.drawImage(canvas, 0, 0, c.width, c.height);
    const src = c.toDataURL('image/webp', 0.92);
    if (src.length <= most) return { src, w: c.width, h: c.height };
  }
  return null;
};

const shiftPart = (p: CopyPart, by: number): CopyPart => {
  const at = (m: Move | null) => (m ? { ...m, keys: m.keys.map((q) => ({ ...q, t: Math.round((q.t + by) * 1000) / 1000 })) } : null);
  return { ...p, in: at(p.in), out: at(p.out), from: Math.max(0, Math.round((p.from + by) * 1000) / 1000), to: Math.round((p.to + by) * 1000) / 1000 };
};

/** A picture's main colour's own pixels, to follow it by. */
const ofOneColour = (p: FoundPart, still: Raster): FoundPart => {
  const mask = new Uint8Array(p.mask.length);
  const box: PxBox = { x0: still.w, y0: still.h, x1: 0, y1: 0 };
  let n = 0;
  for (let q = 0; q < mask.length; q++) {
    if (!p.mask[q]) continue;
    const d = Math.abs(still.data[q * 4] - p.color[0]) + Math.abs(still.data[q * 4 + 1] - p.color[1]) + Math.abs(still.data[q * 4 + 2] - p.color[2]);
    if (d > 84) continue;
    mask[q] = 1;
    n++;
    const x = q % still.w;
    const y = (q - x) / still.w;
    box.x0 = Math.min(box.x0, x);
    box.x1 = Math.max(box.x1, x + 1);
    box.y0 = Math.min(box.y0, y);
    box.y1 = Math.max(box.y1, y + 1);
  }
  return n > 4 ? { ...p, mask, box } : p;
};

/** A logo's turn, frame by frame: its settled shape turned till it agrees best, taken only when turning tells it clearly better than growing alone. */
const withTurn = <K extends { k: number; x: number; y: number; sx: number; sy: number; o: number }>(keys: K[], frames: Raster[], part: FoundPart, not: Rivals | null): (K & { r?: number })[] => {
  if (keys.length < 4) return keys;
  const { w, h } = frames[0];
  const shapeOf = (f: Raster, box: PxBox) => {
    const pts: [number, number][] = [];
    for (let y = Math.max(0, Math.floor(box.y0)); y < Math.min(h, box.y1); y++)
      for (let x = Math.max(0, Math.floor(box.x0)); x < Math.min(w, box.x1); x++) {
        const i = (y * w + x) * 4;
        if (!theirs(not, f.data, y * w + x, part.color) && Math.abs(f.data[i] - part.color[0]) + Math.abs(f.data[i + 1] - part.color[1]) + Math.abs(f.data[i + 2] - part.color[2]) <= 84) pts.push([x, y]);
      }
    if (pts.length < 14) return null;
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    return { pts: pts.map(([x, y]) => [x - cx, y - cy] as [number, number]), cx, cy, size: Math.sqrt(pts.length) };
  };
  const base = shapeOf(frames[0], part.box);
  if (!base) return keys;
  const N = 40;
  const grid = new Uint8Array(N * N);
  const cell = (x: number, y: number, size: number) => {
    const u = Math.floor((x / size / 2.6 + 0.5) * N);
    const v = Math.floor((y / size / 2.6 + 0.5) * N);
    return u < 0 || v < 0 || u >= N || v >= N ? -1 : v * N + u;
  };
  for (const [x, y] of base.pts) {
    const c = cell(x, y, base.size);
    if (c >= 0) grid[c] = 1;
  }
  const agree = (s: NonNullable<ReturnType<typeof shapeOf>>, deg: number) => {
    const a = (-deg * Math.PI) / 180;
    let hit = 0;
    for (const [x, y] of s.pts) {
      const c = cell(x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), s.size);
      if (c >= 0 && grid[c]) hit++;
    }
    return hit / s.pts.length;
  };
  let turn = 0;
  let better = 0;
  const out = keys.map((key, i) => {
    // At rest it is as it is.
    if (i === 0) return { ...key, r: 0 };
    const f = frames[key.k];
    if (!f || key.o < 0.5 || Math.min(key.sx, key.sy) < 0.25) return { ...key, r: turn };
    const fw = part.box.x1 - part.box.x0;
    const fh = part.box.y1 - part.box.y0;
    const mx = (part.box.x0 + part.box.x1) / 2 + key.x * w;
    const my = (part.box.y0 + part.box.y1) / 2 + key.y * h;
    const s = shapeOf(f, { x0: mx - (fw * key.sx) / 2 - 2, y0: my - (fh * key.sy) / 2 - 2, x1: mx + (fw * key.sx) / 2 + 2, y1: my + (fh * key.sy) / 2 + 2 });
    if (!s) return { ...key, r: turn };
    const plain = agree(s, 0);
    let best = plain;
    let at = 0;
    // Turning goes on from where it was: no jumps.
    for (let d = -50; d <= 50; d += 5) {
      const v = agree(s, turn + d);
      if (v > best + 0.01) {
        best = v;
        at = turn + d;
      }
    }
    if (best > plain + 0.08) better++;
    turn = best > plain + 0.03 ? at : 0;
    // Turned, its box is no measure of its size: its area is.
    const size = clamp(s.size / base.size, 0, 3);
    return { ...key, sx: size, sy: size, x: (s.cx - base.cx) / w, y: (s.cy - base.cy) / h, r: turn };
  });
  if (better < 3) return keys;
  // On to its end at the pace it was turning.
  const seen = out.filter((q) => q.o >= 0.5 && Math.min(q.sx, q.sy) >= 0.25);
  const a = seen[seen.length - 1];
  const b = seen[Math.max(0, seen.length - 3)];
  const pace = a && b && a.k !== b.k ? ((a.r ?? 0) - (b.r ?? 0)) / (a.k - b.k) : 0;
  return out.map((q) => (a && q.k > a.k ? { ...q, r: (a.r ?? 0) + pace * (q.k - a.k) } : q));
};

/** A text's ink, frame by frame away from settled, as keys. */
const inkKeys = (inks: Ink[], full: Ink, w: number, h: number, oneByOne = false) => {
  const fw = Math.max(1, full.x1 - full.x0 + 1);
  const fh = Math.max(1, full.y1 - full.y0 + 1);
  const poses: PartPose[] = [];
  let last: PxBox = { x0: full.x0, y0: full.y0, x1: full.x1 + 1, y1: full.y1 + 1 };
  for (const q of inks) {
    const alpha = q.n / Math.max(1, full.n);
    if (alpha < 0.05) {
      poses.push({ ...last, alpha: 0, seen: false });
      break;
    }
    // Too faint to tell its edges: it keeps its size and only its middle is trusted.
    const faint = alpha < 0.4;
    // Letters grow both ways alike; taller but no wider is a line behind them showing through.
    const gx = (q.x1 - q.x0 + 1) / fw;
    const gy = (q.y1 - q.y0 + 1) / fh;
    const grown = Math.abs(gx - gy) < 0.18 ? (gx + gy) / 2 : 1;
    const bw = faint ? last.x1 - last.x0 : fw * grown;
    const bh = faint ? last.y1 - last.y0 : fh * grown;
    const cx = faint ? (last.x0 + last.x1) / 2 : (full.x0 + full.x1 + 1) / 2 + q.cx - full.cx;
    const cy = (full.y0 + full.y1 + 1) / 2 + q.cy - full.cy;
    last = { x0: cx - bw / 2, y0: cy - bh / 2, x1: cx + bw / 2, y1: cy + bh / 2 };
    const area = Math.max(0.05, (bw / fw) * (bh / fh));
    poses.push({ ...last, alpha: Math.min(1, alpha / area), seen: true });
  }
  const keys = awayKeys(poses, { x0: full.x0, y0: full.y0, x1: full.x1 + 1, y1: full.y1 + 1 }, w, h);
  // A hair sideways while it rises (or up while it slides) is the measuring, not the move.
  const most = (c: 'x' | 'y') => Math.max(0, ...keys.map((q) => Math.abs(q[c]) * (c === 'x' ? w : h)));
  const [mx, my] = [most('x'), most('y')];
  // Too faint to be seen for its last few frames: gone when the fade it was in would have ended.
  const [a, b, end] = [keys[keys.length - 3], keys[keys.length - 2], keys[keys.length - 1]];
  if (a && end.o === 0 && b.o > 0.15 && b.o < 0.75 && a.o - b.o > 0.03) end.k = b.k + Math.max(1, Math.min(8, Math.round((b.o * (b.k - a.k)) / (a.o - b.o))));
  return keys.map((q) => ({ ...q, ...(mx < Math.max(3, my * (oneByOne ? 0.9 : 0.35)) ? { x: 0 } : {}), ...(my < Math.max(2, mx * 0.2) ? { y: 0 } : {}) }));
};

const between = (m: Move | null, t: number): PartKey | null => {
  if (!m) return null;
  if (t <= m.keys[0].t) return m.keys[0];
  const i = m.keys.findIndex((q) => q.t >= t);
  if (i < 0) return m.keys[m.keys.length - 1];
  const a = m.keys[i - 1];
  const b = m.keys[i];
  let p = (t - a.t) / Math.max(1e-6, b.t - a.t);
  if (m.curve && m.keys.length === 2) p = bezierEase(m.curve, p);
  const mix = (u: number, v: number) => u + (v - u) * p;
  return { t, x: mix(a.x, b.x), y: mix(a.y, b.y), sx: mix(a.sx, b.sx), sy: mix(a.sy, b.sy), o: mix(a.o, b.o), r: mix(a.r ?? 0, b.r ?? 0), d: mix(a.d ?? 1, b.d ?? 1) };
};

/** How alike a remade part moves to what was seen: its box against the seen one, frame by frame while it moves. */
const seenFit = (ins: PartPose[], outs: PartPose[], full: PxBox, a: Move | null, b: Move | null, holdA: number, holdB: number, w: number, h: number, rate: number) => {
  let sum = 0;
  let n = 0;
  const { x0, y0, x1, y1 } = full;
  const each = (poses: PartPose[], m: Move | null, at: (i: number) => number) => {
    if (!m) return;
    poses.forEach((p, i) => {
      const t = at(i);
      if (t < m.keys[0].t - 1e-6 || t > m.keys[m.keys.length - 1].t + 1e-6 || p.alpha <= 0) return;
      const q = between(m, t)!;
      const cx = (x0 + x1) / 2 + q.x * w;
      const cy = (y0 + y1) / 2 + q.y * h;
      const box = { x0: cx - ((x1 - x0) * q.sx) / 2, y0: cy - ((y1 - y0) * q.sy) / 2, x1: cx + ((x1 - x0) * q.sx) / 2, y1: cy + ((y1 - y0) * q.sy) / 2 };
      // A pixel off on a thin line is still in place.
      const near = Math.abs(box.x0 - p.x0) + Math.abs(box.x1 - p.x1) + Math.abs(box.y0 - p.y0) + Math.abs(box.y1 - p.y1) <= 4;
      sum += (near ? 1 : boxesAgree(box, p)) * (1 - Math.min(1, Math.abs(q.o - p.alpha)));
      n++;
    });
  };
  each(ins, a, (i) => holdA - i / rate);
  each(outs, b, (i) => holdB + i / rate);
  return Math.round(100 * (n ? sum / n : 0.97));
};
const drawnFit = (frames: Raster[], p: FoundPart, m: Move | null, holdA: number, rate: number) => {
  if (!m) return 95;
  let miss = 0;
  let n = 0;
  frames.forEach((f, i) => {
    const t = holdA - i / rate;
    if (t < m.keys[0].t || t > m.keys[m.keys.length - 1].t) return;
    miss += Math.abs((between(m, t)?.d ?? 1) - drawnShare(f, p).share);
    n++;
  });
  return Math.round(clamp(99 - (100 * miss) / Math.max(1, n), 0, 99));
};

const inkFit = (inks: Ink[], full: Ink, m: Move | null, holdA: number, w: number, h: number, rate: number) => {
  if (!m) return 95;
  const fw = Math.max(1, full.x1 - full.x0 + 1);
  const fh = Math.max(1, full.y1 - full.y0 + 1);
  let miss = 0;
  let n = 0;
  inks.forEach((q, i) => {
    const t = holdA - i / rate;
    if (t < m.keys[0].t || t > m.keys[m.keys.length - 1].t) return;
    const k = between(m, t)!;
    const ink = q.n / Math.max(1, full.n);
    miss += Math.min(1, Math.abs(ink - k.o * k.sx * k.sy) * 0.6 + (ink > 0.3 ? Math.abs((q.cx - full.cx) / fw - (k.x * w) / fw) * 0.5 + Math.abs((q.cy - full.cy) / fh - (k.y * h) / fh) * 0.3 : 0));
    n++;
  });
  return Math.round(clamp(99 - (100 * miss) / Math.max(1, n), 0, 99));
};

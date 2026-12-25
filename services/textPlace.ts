import type { Place } from './myStyle.ts';

/*
 * Where a story's super text goes on the picture, chosen as an editor would:
 * by every shot that is under it while it shows. Never over a face or a logo,
 * clear of where the phone apps lay their own names and buttons, on the
 * calmest part there is, and in one place through the film unless moving is
 * worth it. Only arithmetic here; the picture itself is read by
 * services/pictureRead.ts, on this computer.
 */

/** In shares of the picture. */
export interface FaceBox {
  x: number;
  y: number;
  w: number;
  h: number;
  score: number;
}

/* ---------- looking for faces ---------- */

/** The squares of a frame a face is looked for in: all of it, then overlapping parts of it. */
export const faceTiles = (width: number, height: number): { x: number; y: number; side: number }[] => {
  const [long, short] = [Math.max(width, height), Math.min(width, height)];
  const out = [{ x: (width - long) / 2, y: (height - long) / 2, side: long }];
  for (const side of [short, short * 0.55]) {
    const across = (size: number) => {
      const n = Math.max(1, Math.ceil((size - side) / (side * 0.75)) + 1);
      return Array.from({ length: n }, (_, i) => (n === 1 ? (size - side) / 2 : ((size - side) * i) / (n - 1)));
    };
    for (const y of across(height)) for (const x of across(width)) out.push({ x, y, side });
  }
  return out;
};

const overlap = (a: Omit<FaceBox, 'score'>, b: Omit<FaceBox, 'score'>) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
/** One box for each face, however many parts it was seen in: the surest. */
export const sameFaces = (found: FaceBox[]): FaceBox[] => {
  const kept: FaceBox[] = [];
  for (const f of [...found].sort((a, b) => b.score - a.score)) if (!kept.some((k) => overlap(k, f) > 0.4 * Math.min(k.w * k.h, f.w * f.h))) kept.push(f);
  return kept;
};

/* ---------- what a frame is made of ---------- */

/** The grid a frame is read on: its long side in cells. */
const LONG = 64;
export const gridOf = (aspect: number) => (aspect < 1 ? { cols: Math.max(8, Math.round(LONG * aspect)), rows: LONG } : { cols: LONG, rows: Math.max(8, Math.round(LONG / aspect)) });

/** One frame under a text, as it lies in the film's own picture. Each list is one number a cell, row by row, 0–1. */
export interface FrameRead {
  cols: number;
  rows: number;
  faces: FaceBox[];
  /** How much of the cell is a person. */
  body: Float32Array;
  /** Fine detail: a crowd, lights, letters. */
  busy: Float32Array;
  light: Float32Array;
  /** 1 where a logo or other fixed mark of the footage is. */
  marks: Float32Array;
  /** Where words are already on the picture (a name plate, a title, captions of the footage): 1 where they surely are and stand still through the shot, less where it may be a row of people or lights. */
  words: Float32Array;
}

/**
 * The cells of a grey picture that hold a line or two of letters: strong
 * strokes side by side, in a band that is wide, low and full. A crowd or
 * leaves have as many edges, but no such shape.
 */
export const wordCells = (grey: Float32Array, width: number, height: number, cols: number, rows: number): Float32Array => {
  const out = new Float32Array(cols * rows);
  const strokes = new Float32Array(cols * rows);
  const n = new Float32Array(cols * rows);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width - 2; x++) {
      const i = y * width + x;
      const c = Math.floor((y / height) * rows) * cols + Math.floor((x / width) * cols);
      if (Math.abs(grey[i] - grey[i + 2]) > 0.16) strokes[c]++;
      n[c]++;
    }
  for (let c = 0; c < n.length; c++) strokes[c] /= n[c] || 1;
  const inked = strokes.map((s) => (s > 0.12 ? 1 : 0));
  // The gap between two words belongs to their line.
  for (let y = 0; y < rows; y++) for (let x = 1; x < cols - 1; x++) if (!inked[y * cols + x] && inked[y * cols + x - 1] === 1 && inked[y * cols + x + 1] === 1) inked[y * cols + x] = 2;
  // Only what runs along: a lamp or a letter's tail under a line does not join it to the next.
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      let to = x;
      while (to < cols && inked[y * cols + to]) to++;
      if (to - x < 5) inked.fill(0, y * cols + x, y * cols + to);
      x = to;
    }
  const seen = new Uint8Array(cols * rows);
  for (let start = 0; start < inked.length; start++) {
    if (!inked[start] || seen[start]) continue;
    const cells: number[] = [];
    const next = [start];
    seen[start] = 1;
    let [x0, x1, y0, y1] = [cols, 0, rows, 0];
    while (next.length) {
      const c = next.pop()!;
      cells.push(c);
      const [x, y] = [c % cols, Math.floor(c / cols)];
      [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const to = (y + dy) * cols + x + dx;
        if (x + dx >= 0 && x + dx < cols && y + dy >= 0 && y + dy < rows && inked[to] && !seen[to]) {
          seen[to] = 1;
          next.push(to);
        }
      }
    }
    const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
    if (w < 5 || w < h * 2 || h > Math.max(4, LONG * 0.11) || cells.length < w * h * 0.55) continue;
    // Letters stand on something calmer than themselves, over or under them; a row of people has more of them on both sides.
    const beside = (y: number) => {
      if (y < 0 || y >= rows) return 0;
      let sum = 0;
      for (let x = x0; x <= x1; x++) sum += strokes[y * cols + x];
      return sum / w;
    };
    const calm = Math.min(beside(y0 - 2), beside(y1 + 2)) / (cells.reduce((a, c) => a + strokes[c], 0) / cells.length);
    if (calm > 0.35) continue;
    // Nothing at all beside it is how words are set; some of the same is more likely a row of people.
    const sure = calm < 0.15 ? 1 : 0.5;
    // With room round it, more at its ends: words level with it would read on from it.
    for (let y = Math.max(0, y0 - 1); y <= Math.min(rows - 1, y1 + 1); y++) for (let x = Math.max(0, x0 - 3); x <= Math.min(cols - 1, x1 + 3); x++) out[y * cols + x] = Math.max(sure, out[y * cols + x]);
  }
  return out;
};

/** Light and detail, cell by cell, of a grey picture (0–1 a pixel). */
export const lightAndDetail = (grey: Float32Array, width: number, height: number, cols: number, rows: number) => {
  const busy = new Float32Array(cols * rows);
  const light = new Float32Array(cols * rows);
  const n = new Float32Array(cols * rows);
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const c = Math.floor((y / height) * rows) * cols + Math.floor((x / width) * cols);
      busy[c] += Math.abs(grey[i + 1] - grey[i - 1]) + Math.abs(grey[i + width] - grey[i - width]);
      light[c] += grey[i];
      n[c]++;
    }
  for (let c = 0; c < n.length; c++) {
    busy[c] /= n[c] || 1;
    light[c] /= n[c] || 1;
  }
  return { busy, light };
};

/** Grey pictures of the same footage that show different things: a logo is what stays in all of them. */
export const unlikeEachOther = (pictures: Float32Array[], most = 16): Float32Array[] => {
  const out: Float32Array[] = [];
  const apart = (a: Float32Array, b: Float32Array) => {
    let sum = 0;
    for (let i = 0; i < a.length; i += 7) sum += Math.abs(a[i] - b[i]);
    return sum / Math.ceil(a.length / 7);
  };
  for (const p of pictures) if (out.length < most && out.every((o) => o.length === p.length && apart(o, p) > 0.07)) out.push(p);
  return out;
};
/**
 * The pixels of a file's logo: an edge in nearly every picture, in the same
 * shade each time. Null with too few different pictures to tell: in one long
 * shot everything stays where it is.
 */
export const fixedMarks = (pictures: Float32Array[], width: number, height: number): Uint8Array | null => {
  const shown = unlikeEachOther(pictures);
  if (shown.length < 4) return null;
  const out = new Uint8Array(width * height);
  let any = 0;
  for (let y = 2; y < height - 2; y++)
    for (let x = 2; x < width - 2; x++) {
      const i = y * width + x;
      let edges = 0;
      let sum = 0;
      let square = 0;
      for (const g of shown) {
        const v = g[i];
        if (Math.max(Math.abs(v - g[i - 2]), Math.abs(v - g[i + 2]), Math.abs(v - g[i - 2 * width]), Math.abs(v - g[i + 2 * width])) > 0.12) edges++;
        sum += v;
        square += v * v;
      }
      const mean = sum / shown.length;
      const spread = Math.sqrt(Math.max(0, square / shown.length - mean * mean));
      if (edges >= shown.length * 0.6 && spread < 0.2) {
        out[i] = 1;
        any++;
      }
    }
  // A mark is a small thing: this much of the picture is something else (a screen recording, a frame round it).
  return any > 0 && any < out.length * 0.12 ? out : null;
};

/** Letters stand still while a crowd or lights go by: what only one frame of a shot takes for a line of them counts for less. `frames` are of one shot, in order. */
export const stillWords = (frames: Pick<FrameRead, 'words'>[]) => {
  const found = frames.map((f) => f.words.slice());
  frames.forEach((f, i) => {
    for (let c = 0; c < f.words.length; c++) if (f.words[c] && !found[i - 1]?.[c] && !found[i + 1]?.[c]) f.words[c] *= 0.4;
  });
};

/** How sure it is that there is a face: by the finder, or by there being the top of a person. */
export const faceWeight = (f: FaceBox, read: Pick<FrameRead, 'cols' | 'rows' | 'body'>): number => {
  const share = (x0: number, y0: number, x1: number, y1: number) => {
    let sum = 0;
    let n = 0;
    for (let y = Math.max(0, Math.floor(y0 * read.rows)); y < Math.min(read.rows, Math.ceil(y1 * read.rows)); y++)
      for (let x = Math.max(0, Math.floor(x0 * read.cols)); x < Math.min(read.cols, Math.ceil(x1 * read.cols)); x++) {
        sum += read.body[y * read.cols + x];
        n++;
      }
    return n ? sum / n : 0;
  };
  const sure = Math.min(1, Math.max(0, (f.score - 0.5) / 0.2));
  // A person here and nothing of one above: a head, however small. On a chest there is more of them over it.
  const head = share(f.x, f.y + f.h * 0.3, f.x + f.w, f.y + f.h) > 0.45 && share(f.x, f.y - f.h * 0.6, f.x + f.w, f.y - f.h * 0.1) < 0.25;
  return head ? Math.max(0.8, sure) : sure;
};

/* ---------- choosing ---------- */

export interface TextRoom {
  /** The text's own size, in shares of the picture. */
  w: number;
  h: number;
  /** The side its design sets it to. */
  side: Place['h'];
  /** Its size may be brought down for a better place (not one the user has set). */
  smaller: boolean;
  frames: FrameRead[];
}
export interface TextSpot {
  /** Its middle, in shares of the picture. */
  x: number;
  y: number;
  /** Its size, of what it was. */
  size: number;
  side: Place['h'];
  /** How much of a dark halo it needs to be read there, 0–1. */
  shade: number;
}

/** What phones and players lay their own things over; a text stays between. */
const clearOf = (aspect: number) => (aspect < 0.8 ? { top: 0.115, bottom: 0.82, side: 0.05, right: 0.89 } : { top: 0.06, bottom: 0.93, side: 0.05, right: 0.95 });
/** Where a text sits when every place is as good: low, but clear of the edge. */
const rest = (aspect: number) => (aspect < 0.8 ? 0.68 : 0.82);
const MOVE = 0.12;

/** Sums over any box of a grid in four steps. */
const summed = (cells: Float32Array, cols: number, rows: number) => {
  const t = new Float64Array((cols + 1) * (rows + 1));
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) t[(y + 1) * (cols + 1) + x + 1] = cells[y * cols + x] + t[y * (cols + 1) + x + 1] + t[(y + 1) * (cols + 1) + x] - t[y * (cols + 1) + x];
  return (x0: number, y0: number, x1: number, y1: number) => t[y1 * (cols + 1) + x1] - t[y0 * (cols + 1) + x1] - t[y1 * (cols + 1) + x0] + t[y0 * (cols + 1) + x0];
};

interface Choice extends TextSpot {
  cost: number;
}
const choicesFor = (text: TextRoom, aspect: number): Choice[] => {
  const zone = clearOf(aspect);
  const low = rest(aspect);
  const reads = text.frames.map((f) => ({ f, faces: f.faces.map((b) => ({ b, weight: faceWeight(b, f) })), body: summed(f.body, f.cols, f.rows), busy: summed(f.busy, f.cols, f.rows), light: summed(f.light, f.cols, f.rows), marks: summed(f.marks, f.cols, f.rows), words: summed(f.words, f.cols, f.rows) }));
  // Many small faces are a crowd: no one of them is what is looked at. A large one always is.
  const crowds = reads.map(({ faces }) => {
    const largest = Math.max(1e-6, ...faces.map((q) => (q.weight > 0.3 ? q.b.w * q.b.h : 0)));
    const many = faces.reduce((n, q) => n + q.weight * Math.min(1, (q.b.w * q.b.h) / largest), 0);
    return { largest, share: largest > 0.02 ? 1 : 1 / Math.sqrt(Math.max(1, many)) };
  });
  const out: Choice[] = [];
  for (const size of text.smaller ? [1, 0.9, 0.8, 0.74, 0.64] : [1]) {
    const [w, h] = [text.w * size, text.h * size];
    // Across: where the design has it; a little aside where that clears a logo; on a wide picture the other sides too.
    const at = (side: Place['h']) => (side === 'left' ? Math.max(zone.side, 0.07) + w / 2 : side === 'right' ? zone.right - 0.02 - w / 2 : 0.5);
    const across: { x: number; side: Place['h']; extra: number }[] = [{ x: at(text.side), side: text.side, extra: 0 }];
    if (text.side === 'center') for (const dx of [0.03, 0.05, -0.03, -0.05]) across.push({ x: 0.5 + dx, side: 'center', extra: 0.03 + Math.abs(dx) * 3 });
    if (aspect > 1.2) for (const side of ['left', 'right'] as const) if (side !== text.side) across.push({ x: at(side), side, extra: 0.3 });
    if (text.side !== 'center') across.push({ x: at(text.side) + 0.08, side: text.side, extra: 0.15 });
    for (const { x, side, extra } of across) {
      if (w < zone.right - zone.side && (x - w / 2 < zone.side - 1e-6 || x + w / 2 > zone.right + (side === 'center' ? 0.06 : 1e-6))) continue;
      // On the same steps for every text, tall or short, so that staying is staying exactly.
      for (let step = Math.ceil((zone.top + h / 2) * 100 - 1e-6); step <= (zone.bottom - h / 2) * 100 + 1e-6; step++) {
        const y = step / 100;
        const [l, t, r, b] = [Math.max(0, x - w / 2), y - h / 2, Math.min(1, x + w / 2), y + h / 2];
        let [mark, face, body, busy, light, crowd, bright, written] = [0, 0, 0, 0, 0, 0, 0, 0];
        for (const [n, { f, faces, ...sum }] of reads.entries()) {
          const [x0, x1] = [Math.floor(l * f.cols), Math.min(f.cols, Math.ceil(r * f.cols))];
          const [y0, y1] = [Math.floor(t * f.rows), Math.min(f.rows, Math.ceil(b * f.rows))];
          const cells = Math.max(1, (x1 - x0) * (y1 - y0));
          const share = (s: typeof sum.body) => s(x0, y0, x1, y1) / cells;
          mark = Math.max(mark, share(sum.marks));
          written = Math.max(written, share(sum.words));
          body += share(sum.body) / reads.length;
          const [detail, glow] = [share(sum.busy), share(sum.light)];
          busy += detail / reads.length;
          light += glow / reads.length;
          crowd = Math.max(crowd, detail);
          bright = Math.max(bright, glow);
          // The largest face counts whole; the far ones behind it hardly.
          const { largest, share: each } = crowds[n];
          for (const { b: q, weight } of faces) {
            const box = { x: l - 0.01, y: t - 0.008, w: r - l + 0.02, h: b - t + 0.016 };
            // From the eyes to the mouth is what a face is; over the hair or the chin is the lesser harm where it fills the picture.
            const eyes = { x: q.x + q.w * 0.1, y: q.y + q.h * 0.38, w: q.w * 0.8, h: q.h * 0.45 };
            const hid = 0.35 * (overlap(box, q) / (q.w * q.h)) + 0.65 * (overlap(box, eyes) / (eyes.w * eyes.h));
            face = Math.max(face, each * weight * hid * Math.min(1, (q.w * q.h) / largest));
          }
        }
        const cost = (mark > 0 ? 3 + mark * 40 : 0) + Math.min(0.4, written * 6) + written * 4 + face * 4 + (face > 0.12 ? 3 : 0) + body * 0.12 + busy * 3 + Math.max(0, light - 0.35) * 1.5 + Math.max(0, bright - 0.3) * 2 + Math.abs(y - low) * 0.25 + (1 - size) * 1.2 + (size < 0.7 ? 0.3 : 0) + (aspect < 0.8 && b > 0.5 ? Math.max(0, r - zone.right) * 4 : 0) + extra;
        out.push({ x, y, size, side, shade: Math.min(1, Math.max(0, crowd * 6 + Math.max(0, bright - 0.25) * 2.2)), cost });
      }
    }
  }
  return out;
};

const r3 = (n: number) => Math.round(n * 1000) / 1000;
/**
 * A place for each text, in the film's order; null for one with nothing read
 * under it. `before`: where the text shown before the first of them is.
 */
export const choosePlaces = (texts: TextRoom[], aspect: number, before?: { x: number; y: number }): (TextSpot | null)[] => {
  type Way = { cost: number; at: Choice; prev: Way | null };
  let ways: Way[] = [];
  const last: (number | null)[] = [];
  const lists = texts.map((t) => (t.frames.length ? choicesFor(t, aspect) : []));
  const moved = (a: { x: number; y: number }, b: { x: number; y: number }) => (Math.abs(a.y - b.y) > 0.006 || Math.abs(a.x - b.x) > 0.12 ? MOVE : 0);
  let started = false;
  for (const list of lists) {
    last.push(list.length ? 1 : null);
    if (!list.length) continue;
    if (!started) ways = list.map((at) => ({ cost: at.cost + (before ? moved(before, at) : 0), at, prev: null }));
    else {
      // The cheapest way so far, or the cheapest one that is already at this place.
      const best = ways.reduce((a, b) => (b.cost < a.cost ? b : a));
      const near = new Map<number, Way[]>();
      for (const w of ways) {
        const k = Math.round(w.at.y * 100);
        near.set(k, [...(near.get(k) ?? []), w]);
      }
      ways = list.map((at) => {
        let prev = best;
        let cost = best.cost + moved(best.at, at);
        const k = Math.round(at.y * 100);
        for (const w of near.get(k) ?? [])
          if (w.cost + moved(w.at, at) < cost) {
            prev = w;
            cost = w.cost + moved(w.at, at);
          }
        return { cost: cost + at.cost, at, prev };
      });
    }
    started = true;
  }
  const path: Choice[] = [];
  if (ways.length) for (let w: Way | null = ways.reduce((a, b) => (b.cost < a.cost ? b : a)); w; w = w.prev) path.unshift(w.at);
  return last.map((has) => {
    const at = has ? path.shift() : undefined;
    return at ? { x: r3(at.x), y: r3(at.y), size: at.size, side: at.side, shade: r3(at.shade) } : null;
  });
};

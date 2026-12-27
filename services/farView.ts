/**
 * The timeline from afar (Mock B, 2026-12-27). A line two or three pixels wide
 * says nothing by its colour, and hundreds of them in four colours read as a
 * barcode. So lines too narrow to tell apart are drawn joined into passages,
 * in one quiet colour a track, and come apart into their own colours as the
 * timeline zooms in. Only the drawing joins: no line's time, words or cuts change.
 */

export type Span = { from: number; to: number };

/** The least a passage is wide (px). */
export const PASSAGE_PX = 34;
/** How wide a usual line is (px) when its own colour starts to show, and when it has it whole. */
const COLOUR_FROM_PX = 14;
const COLOUR_WHOLE_PX = 34;

const smooth = (v: number, a: number, b: number) => {
  const k = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/** How long a usual line is: the middle one, held to 2–8 s so an odd script doesn't move the change far. */
export const usualLine = (lines: Span[]) => {
  if (lines.length === 0) return 5;
  const lengths = lines.map((l) => l.to - l.from).sort((a, b) => a - b);
  return Math.min(8, Math.max(2, lengths[lengths.length >> 1]));
};

/** 0 from afar (one colour a track, lines joined) to 1 near (every line by itself, in its colour). */
export const nearness = (usual: number, windowSeconds: number, width: number) =>
  width > 0 && windowSeconds > 0 ? smooth((usual * width) / windowSeconds, COLOUR_FROM_PX, COLOUR_WHOLE_PX) : 1;

/** The least a passage lasts (s) at this zoom; 0 once every line stands by itself. */
export const leastPassage = (near: number, windowSeconds: number, width: number) =>
  near >= 1 || width <= 0 ? 0 : ((1 - near) * PASSAGE_PX * windowSeconds) / width;

/** The order of the lines in time, and for each the length at which the seam after it closes. */
export type Seams = { order: number[]; closes: number[] };

/**
 * The shortest stretch joins the neighbour across the smaller pause, again and
 * again until one is left. Each seam keeps the length at which it closed, so a
 * zoom only opens or closes seams: none ever moves.
 */
export const passageSeams = (lines: Span[]): Seams => {
  const order = lines.map((_, i) => i).sort((a, b) => lines[a].from - lines[b].from || a - b);
  const closes = new Array<number>(order.length).fill(Infinity);
  const parts = order.map((i, at) => ({ from: lines[i].from, to: lines[i].to, last: at }));
  let least = 0;
  while (parts.length > 1) {
    let s = 0;
    for (let i = 1; i < parts.length; i++) if (parts[i].to - parts[i].from < parts[s].to - parts[s].from) s = i;
    least = Math.max(least, parts[s].to - parts[s].from);
    const before = s > 0 ? parts[s].from - parts[s - 1].to : Infinity;
    const after = s < parts.length - 1 ? parts[s + 1].from - parts[s].to : Infinity;
    const left = before < after ? s - 1 : s;
    const [a, b] = [parts[left], parts[left + 1]];
    closes[a.last] = least;
    parts.splice(left, 2, { from: a.from, to: Math.max(a.to, b.to), last: b.last });
  }
  return { order, closes };
};

/** Each line's passage, by the line's place in the list given to passageSeams. With `least` 0 every line is its own. */
export const passageIds = ({ order, closes }: Seams, least: number): number[] => {
  const ids = new Array<number>(order.length);
  let id = 0;
  order.forEach((line, at) => {
    ids[line] = id;
    if (!(closes[at] < least)) id++;
  });
  return ids;
};

export type Run<T extends Span> = Span & { items: T[] };

/**
 * What is drawn as one clip: neighbours of one passage, unless what lies
 * between them is wide enough to see (`gap` seconds): a line with no sound or
 * a break of music stays open. `kind` keeps apart what looks different
 * (muted, a clip of the original).
 */
export const passageRuns = <T extends Span>(items: T[], passageOf: (item: T) => number, gap: number, kindOf: (item: T) => string = () => ''): Run<T>[] => {
  const out: Run<T>[] = [];
  let key = '';
  for (const item of [...items].sort((a, b) => a.from - b.from)) {
    const own = `${passageOf(item)}|${kindOf(item)}`;
    const run = out[out.length - 1];
    if (run && own === key && item.from - run.to < gap) {
      run.items.push(item);
      run.to = Math.max(run.to, item.to);
    } else out.push({ from: item.from, to: item.to, items: [item] });
    key = own;
  }
  return out;
};

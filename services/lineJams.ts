/**
 * Where the lines of a jam go: lines that follow each other with no silence
 * to spare, where one line that runs long makes the ones after it start late
 * (or the ones before it start early). Fixing one line at a time can't undo
 * that, since each has its neighbour in the way, so the whole run is placed
 * at once, and the lines that take more time than the original gave them are
 * shortened a little at a time until every line is back on its own time, or
 * nothing more may be shortened.
 *
 * Pure numbers: positions are where each line's first word is heard, in
 * seconds. What a line may give up (its pauses, a small stretch) is told by
 * the caller (autoDirector.ts), which also judges the outcome.
 */

export interface JamLine {
  /** Where the original says the line, and where the next line of the original starts (null: none). */
  src: number;
  /** Where the line's first word should be: `src`, or where it is now when that is in sync. */
  want: number;
  /** Seconds to the next line's first word, at least, with `close` seconds of pauses closed up and read `rate` times as fast. */
  step: (close: number, rate: number) => number;
  /** The most of its pauses that may be closed up, in seconds, and the fastest it may be read. */
  maxClose: number;
  maxRate: number;
}

export interface JamPlan {
  at: number[];
  close: number[];
  rate: number[];
}

const CLOSE_STEP = 0.05;
const RATE_STEP = 0.01;
const EPS = 1e-9;

/**
 * The non-decreasing sequence closest to `values`: by squares (a miss is
 * shared by every line in the run) or by absolute distance (a miss is kept on
 * as few lines as can be, the rest stay exactly where they want to be).
 */
export const nonDecreasing = (values: number[], by: 'squares' | 'distance'): number[] => {
  const middle = (list: number[]) => {
    if (by === 'squares') return list.reduce((a, b) => a + b, 0) / list.length;
    const sorted = [...list].sort((a, b) => a - b);
    const m = sorted.length >> 1;
    return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
  };
  const blocks: { list: number[]; value: number }[] = [];
  for (const value of values) {
    blocks.push({ list: [value], value });
    while (blocks.length > 1 && blocks[blocks.length - 2].value > blocks[blocks.length - 1].value) {
      const last = blocks.pop()!;
      const prev = blocks.pop()!;
      const list = [...prev.list, ...last.list];
      blocks.push({ list, value: middle(list) });
    }
  }
  return blocks.flatMap((block) => block.list.map(() => block.value));
};

/** Each line's place, in order and never closer than its step, between the walls either side; null when they don't fit between them. */
const place = (lines: JamLine[], close: number[], rate: number[], from: number, to: number, by: 'squares' | 'distance') => {
  const offsets: number[] = [];
  let running = 0;
  lines.forEach((line, i) => {
    offsets.push(running);
    running += line.step(close[i], rate[i]);
  });
  // `to` is where the next line's first word is: the last line must leave its own step before it.
  const high = to - running;
  if (from > high + EPS) return { at: null, offsets, running };
  const solved = nonDecreasing(lines.map((line, i) => line.want - offsets[i]), by);
  return { at: solved.map((u, i) => Math.min(high, Math.max(from, u)) + offsets[i]), offsets, running };
};

/**
 * Every plan worth judging for a run of lines, from nothing shortened to all
 * that may be. `from` is the earliest the first line's first word may be, `to`
 * where the first word after the run is (Infinity: nothing after). Each step
 * shortens the line that overruns its own time the most, among those holding
 * a line that is off (`tolerance`) up: its pauses first, then its speed.
 */
export const jamPlans = (lines: JamLine[], { from, to, tolerance }: { from: number; to: number; tolerance: number }): JamPlan[] => {
  const close = lines.map(() => 0);
  const rate = lines.map(() => 1);
  const plans: JamPlan[] = [];
  const most = lines.reduce((sum, line) => sum + Math.ceil(line.maxClose / CLOSE_STEP) + Math.ceil((line.maxRate - 1) / RATE_STEP) + 1, 1);
  for (let round = 0; round <= most; round++) {
    let guide: number[] | null = null;
    for (const by of ['squares', 'distance'] as const) {
      const { at } = place(lines, close, rate, from, to, by);
      if (!at) continue;
      guide ??= at;
      plans.push({ at, close: [...close], rate: [...rate] });
    }
    // The lines that touch a line that is off: only shortening one of them helps it.
    const step = lines.map((line, i) => line.step(close[i], rate[i]));
    const room = lines.map((line, i) => (i + 1 < lines.length ? lines[i + 1].src : Number.isFinite(to) ? to : Infinity) - line.src);
    const over = step.map((s, i) => s - room[i]);
    const useful = lines.map(() => guide === null);
    if (guide) {
      let start = 0;
      for (let i = 0; i < lines.length; i++) {
        const touches = i + 1 < lines.length && guide[i + 1] - guide[i] <= step[i] + 0.005;
        if (touches) continue;
        const off = lines.some((line, k) => k >= start && k <= i && Math.abs(guide![k] - line.src) > tolerance);
        for (let k = start; k <= i; k++) useful[k] = off || over[k] > tolerance;
        start = i + 1;
      }
    }
    let pick = -1;
    lines.forEach((line, i) => {
      const spare = close[i] < line.maxClose - EPS || rate[i] < line.maxRate - EPS;
      // The most overrun first; once those can give no more, the lines between take up what is left of the delay.
      if (useful[i] && spare && (pick < 0 || over[i] > over[pick])) pick = i;
    });
    if (pick < 0) break;
    if (close[pick] < lines[pick].maxClose - EPS) close[pick] = Math.min(lines[pick].maxClose, close[pick] + CLOSE_STEP);
    else rate[pick] = Math.min(lines[pick].maxRate, Math.round((rate[pick] + RATE_STEP) * 1000) / 1000);
  }
  return plans;
};

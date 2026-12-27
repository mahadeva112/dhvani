/**
 * Where a dub line would be cut with the pointer on its words: the gaps
 * between them as the text is laid out in its clip, not where they fall in
 * time, so the scissors stand between the two words they part. Pixels, from
 * the clip's own top left corner.
 */

/** A word as written: its place in the line, and its box. */
export interface WordBox {
  /** Its index into the line's words. */
  k: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** A gap between two written words. */
export interface TextGap {
  /** The word before it. */
  k: number;
  x: number;
  top: number;
  bottom: number;
  /** On the lower rows of the text: the scissors go under it, not over the rows above. */
  low: boolean;
}

/** The pointer this near a gap, in pixels, brings the scissors out. */
export const SCISSORS_PX = 11;
/** At the end of a row, the gap stands this far after its last word. */
const ROW_END_PX = 3;

/**
 * Every gap in a clip. `pieces`: its words by piece (a stretch of the line
 * between two of the original's pauses, written on its own), with the piece's
 * left edge: two pieces part right there, the clip's whole height. A piece too
 * narrow to be written has no words, but is parted from its neighbours all the
 * same; `first` is its first word.
 */
export const gapsInText = (pieces: { first: number; left: number; words: WordBox[] }[], height: number): TextGap[] =>
  pieces.flatMap(({ first, left, words }, n) => {
    const gaps: TextGap[] = n > 0 ? [{ k: first - 1, x: left, top: 0, bottom: height, low: false }] : [];
    /** Each row's top; a row's words share one. */
    const rows: number[] = [];
    const rowOf = (w: WordBox) => {
      const at = rows.findIndex((top) => Math.abs(top - w.top) < (w.bottom - w.top) / 2);
      return at >= 0 ? at : rows.push(w.top) - 1;
    };
    const placed = words.map((w) => ({ w, row: rowOf(w) }));
    placed.slice(0, -1).forEach(({ w, row }, i) => {
      const next = placed[i + 1];
      gaps.push({ k: w.k, x: next.row === row ? (w.right + next.w.left) / 2 : w.right + ROW_END_PX, top: w.top, bottom: w.bottom, low: rows.length > 1 && row >= rows.length / 2 });
    });
    return gaps;
  });

/** The gap nearest the pointer, on the row it is on (or the nearest row), and how far along it is. */
export const nearestGap = (gaps: TextGap[], x: number, y: number): { gap: TextGap; away: number } | null => {
  let best: { gap: TextGap; away: number; off: number } | null = null;
  for (const gap of gaps) {
    const off = Math.max(0, gap.top - y, y - gap.bottom);
    const away = Math.abs(gap.x - x);
    if (!best || off < best.off - 0.5 || (off < best.off + 0.5 && away < best.away)) best = { gap, away, off };
  }
  return best && { gap: best.gap, away: best.away };
};

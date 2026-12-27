/** One stretch of a take's words beside the line's: the same, said only by the take, or left out by it. */
export interface TakeDiffPart {
  text: string;
  kind: 'same' | 'new' | 'gone';
}

/** Words kept either side of a change, so it is clear where in the line it is. */
const CONTEXT = 3;
/** With more of its words than this being other words, the take is a new wording: shown whole. */
const MOSTLY_NEW = 0.5;

const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean);

/**
 * How what a take says differs from what the line says now, for the take list:
 * only the words that differ, with a few around them. Word by word, marks and
 * all, so "और-गहरी" for और गहरी shows as those words and not as a hyphen. Null
 * when both say the same.
 */
export const takeDiff = (line: string, take: string): TakeDiffPart[] | null => {
  const a = wordsOf(line);
  const b = wordsOf(take);
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  }
  // Stretches in order; at each place that differs, the line's words and the take's.
  const runs: ({ same: string[] } | { gone: string[]; fresh: string[] })[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    const last = runs[runs.length - 1];
    if (i < a.length && j < b.length && a[i] === b[j]) {
      if (last && 'same' in last) last.same.push(b[j]);
      else runs.push({ same: [b[j]] });
      i++;
      j++;
      continue;
    }
    const change = last && 'gone' in last ? last : { gone: [] as string[], fresh: [] as string[] };
    if (change !== last) runs.push(change);
    if (j < b.length && (i >= a.length || lcs[i][j + 1] >= lcs[i + 1][j])) change.fresh.push(b[j++]);
    else change.gone.push(a[i++]);
  }
  if (!runs.some((run) => 'gone' in run)) return null;
  const fresh = runs.reduce((n, run) => n + ('gone' in run ? run.fresh.length : 0), 0);
  if (fresh > b.length * MOSTLY_NEW) return [{ text: b.join(' '), kind: 'same' }];
  return runs.map((run, n): TakeDiffPart => {
    // Words left out are shown only where none came in their place.
    if ('gone' in run) return run.fresh.length ? { text: run.fresh.join(' '), kind: 'new' } : { text: run.gone.join(' '), kind: 'gone' };
    const first = n === 0;
    const end = n === runs.length - 1;
    const room = CONTEXT * (first || end ? 1 : 2);
    if (run.same.length <= room) return { text: run.same.join(' '), kind: 'same' };
    const head = first ? '' : run.same.slice(0, CONTEXT).join(' ');
    const tail = end ? '' : run.same.slice(-CONTEXT).join(' ');
    return { text: `${head}…${tail}`, kind: 'same' };
  });
};

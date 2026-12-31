/*
 * A sentence as CLIP reads it: cut into the pieces its word list has
 * (byte pairs joined in the order the list gives), between a start and an end.
 */

export interface WordList {
  model: { vocab: Record<string, number>; merges: (string | [string, string])[] };
}

const START = 49406;
const END = 49407;
/** The most pieces it reads, start and end counted. */
const MOST = 77;

/** Every byte as a letter that can be seen, as the list writes them. */
const letters = (() => {
  const keep: number[] = [];
  for (const [a, b] of [[33, 126], [161, 172], [174, 255]]) for (let i = a; i <= b; i++) keep.push(i);
  const out: string[] = [];
  let extra = 0;
  for (let b = 0; b < 256; b++) out[b] = String.fromCodePoint(keep.includes(b) ? b : 256 + extra++);
  return out;
})();

export const clipReader = (list: WordList) => {
  const { vocab } = list.model;
  const rank = new Map(list.model.merges.map((m, i) => [Array.isArray(m) ? m.join(' ') : m, i]));
  const kept = new Map<string, number[]>();
  const pieces = (word: string): number[] => {
    const was = kept.get(word);
    if (was) return was;
    const parts = [...new TextEncoder().encode(word)].map((b) => letters[b]);
    parts[parts.length - 1] += '</w>';
    while (parts.length > 1) {
      let best = Infinity;
      let at = -1;
      for (let i = 0; i + 1 < parts.length; i++) {
        const r = rank.get(`${parts[i]} ${parts[i + 1]}`);
        if (r !== undefined && r < best) {
          best = r;
          at = i;
        }
      }
      if (at < 0) break;
      const pair = `${parts[at]} ${parts[at + 1]}`;
      for (let i = 0; i + 1 < parts.length; i++) if (`${parts[i]} ${parts[i + 1]}` === pair) parts.splice(i, 2, parts[i] + parts[i + 1]);
    }
    const ids = parts.map((p) => vocab[p]).filter((n) => n !== undefined);
    kept.set(word, ids);
    return ids;
  };
  return (text: string): number[] => {
    const words = text.normalize('NFC').toLowerCase().match(/'s|'t|'re|'ve|'m|'ll|'d|\p{L}+|\p{N}|[^\s\p{L}\p{N}]+/gu) ?? [];
    return [START, ...words.flatMap(pieces).slice(0, MOST - 2), END];
  };
};

/**
 * What changed between a line as it was first written and as the user left it,
 * word by word. No files and no model: the app's page uses it too
 * (services/memoryWatch.ts).
 */

/** Tags such as [laughs] and pause marks are how a line is said, not its words. */
export const plain = (text) =>
  String(text ?? '')
    .normalize('NFC')
    .replace(/\[[^\]]*\]/gu, ' ')
    .replace(/[‖¦]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();

/** The text by its letters and signs alone, so a comma or a space is no difference. */
export const bare = (text) => plain(text).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');

export const lineWords = (text) => plain(text).split(/[\s.,;:!?।॥"'“”‘’()[\]{}…—–-]+/u).filter(Boolean);

/** The swaps from `was` to `line`: short runs of words taken out where others came in. */
export const swaps = (was, line) => {
  const [a, b] = [lineWords(was), lineWords(line)];
  const common = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) common[i][j] = a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
  }
  const found = [];
  let [i, j] = [0, 0];
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      i += 1;
      j += 1;
      continue;
    }
    const [out, into] = [[], []];
    while ((i < a.length || j < b.length) && !(i < a.length && j < b.length && a[i] === b[j])) {
      if (j >= b.length || (i < a.length && common[i + 1][j] >= common[i][j + 1])) out.push(a[i++]);
      else into.push(b[j++]);
    }
    if (out.length === 1 && into.length >= 1 && into.length <= 3) found.push({ word: out[0], say: into.join(' ') });
  }
  return found;
};

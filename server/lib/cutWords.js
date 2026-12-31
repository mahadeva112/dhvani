/**
 * A take's word times, carried through the silence cut out of it.
 *
 * Forced alignment is paid for by the length of the audio, and every cut
 * makes the audio of a line a new one. But a cut only ever takes silence out
 * between words, so the times in the cut line and in the take as it was
 * voiced say the same thing: each can be worked out from the other. Sync
 * keeps the times of the take as voiced, and another join setting, which cuts
 * the same take differently, needs no alignment of its own.
 *
 * `cuts` are the sample ranges taken out of the take, in order (`[{ start, end }]`).
 */

/** The words' times in the take as voiced, from their times in the line cut by `cuts`. */
export const wordsBeforeCuts = (words, cuts, sampleRate) => {
  let removed = 0;
  // Where each cut's join falls in the cut line, and what had come out by then.
  const joins = cuts.map((cut) => {
    const at = (cut.start - removed) / sampleRate;
    removed += cut.end - cut.start;
    return { at, after: removed / sampleRate };
  });
  const back = (t, isEnd) => {
    let shift = 0;
    for (const join of joins) {
      // A word that ends at a join is before the cut; one that starts there is after it.
      if (isEnd ? t > join.at + 1e-6 : t >= join.at - 1e-6) shift = join.after;
      else break;
    }
    return t + shift;
  };
  return words.map((word) => {
    const start = back(word.start, false);
    return { ...word, start, end: Math.max(start + (word.end - word.start), back(word.end, true)) };
  });
};

/** Whether any of it is said: ElevenLabs lists the spaces between the words as words of their own, each as long as the silence there. */
const isSaid = (word) => /[\p{L}\p{N}]/u.test(String(word.text ?? ''));

/**
 * The words' times in the line cut by `cuts`, from their times in the take as
 * voiced; null when a cut goes into a word, which these times can't answer for.
 * A space is the silence the cuts are made in: it gets shorter, and is left out
 * when nothing of it is left.
 */
export const wordsAfterCuts = (words, cuts, sampleRate, slack = 0.03) => {
  const out = [];
  for (const word of words) {
    const said = isSaid(word);
    let start = word.start;
    let end = word.end;
    for (const cut of cuts) {
      const from = cut.start / sampleRate;
      const to = cut.end / sampleRate;
      const taken = Math.min(word.end, to) - Math.max(word.start, from);
      // Forced alignment's edges are coarse: a word may reach a little into the silence beside it.
      if (said && taken > slack && taken > (word.end - word.start) * 0.25) return null;
      start -= Math.max(0, Math.min(word.start, to) - from);
      end -= Math.max(0, Math.min(word.end, to) - from);
    }
    if (end > start) out.push({ ...word, start, end });
    else if (said) return null;
  }
  return out;
};

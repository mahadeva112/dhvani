/**
 * Stray speakers: Scribe sometimes gives one person's voice a second speaker id
 * for a few words (a laugh, a raised voice). A speaker heard only that briefly
 * is folded back into whoever speaks around it, so a one-person file stays one
 * speaker. Someone who says a whole sentence in one go is no stray, however
 * short: a questioner asks once, for 4 seconds, before an 8-minute answer.
 * Works on Scribe's own words (`speaker_id`, `type`, `start`, `end`).
 */

/** A speaker is stray when under this share of all speech AND under STRAY_MAX_SECONDS. */
export const STRAY_MAX_SHARE = 0.03;
export const STRAY_MAX_SECONDS = 4;
/** This many words in a row, over this long, with no one else between them, is a turn of a real speaker. */
export const TURN_MIN_WORDS = 5;
export const TURN_MIN_SECONDS = 1.5;

const isSpokenWord = (word) => (word?.type || 'word') === 'word' && word?.speaker_id != null;
const spokenSeconds = (word) => Math.max(0, Number(word.end) - Number(word.start)) || 0;

/** The speakers who take at least one real turn (see TURN_MIN_WORDS). */
const turnTakers = (words) => {
  const takers = new Set();
  let run = null;
  for (const word of words) {
    if (!isSpokenWord(word)) continue;
    if (run?.id !== word.speaker_id) run = { id: word.speaker_id, count: 0, start: Number(word.start) };
    run.count += 1;
    if (run.count >= TURN_MIN_WORDS && Number(word.end) - run.start >= TURN_MIN_SECONDS) takers.add(run.id);
  }
  return takers;
};

/**
 * Returns `{ words, folded }`: the words with every stray speaker's words given
 * to the speaker before them (or after, at the very start), and the stray ids.
 * Nothing changes when fewer than two speakers are heard.
 */
export const foldStraySpeakers = (words = [], { maxShare = STRAY_MAX_SHARE, maxSeconds = STRAY_MAX_SECONDS } = {}) => {
  const seconds = new Map();
  let total = 0;
  for (const word of words) {
    if (!isSpokenWord(word)) continue;
    const s = spokenSeconds(word);
    seconds.set(word.speaker_id, (seconds.get(word.speaker_id) || 0) + s);
    total += s;
  }
  if (seconds.size < 2 || total <= 0) return { words, folded: [] };

  const real = turnTakers(words);
  const stray = new Set(
    [...seconds].filter(([id, s]) => s / total < maxShare && s < maxSeconds && !real.has(id)).map(([id]) => id)
  );
  // Every speaker stray (a very short file): keep them all as heard.
  if (stray.size === 0 || stray.size === seconds.size) return { words, folded: [] };

  // The kept speaker nearest each word: the one before it, else the one after.
  const keptBefore = [];
  let last = null;
  for (const word of words) {
    if (isSpokenWord(word) && !stray.has(word.speaker_id)) last = word.speaker_id;
    keptBefore.push(last);
  }
  const keptAfter = new Array(words.length).fill(null);
  let next = null;
  for (let i = words.length - 1; i >= 0; i -= 1) {
    if (isSpokenWord(words[i]) && !stray.has(words[i].speaker_id)) next = words[i].speaker_id;
    keptAfter[i] = next;
  }

  const out = words.map((word, i) =>
    word?.speaker_id != null && stray.has(word.speaker_id)
      ? { ...word, speaker_id: keptBefore[i] ?? keptAfter[i] ?? word.speaker_id }
      : word
  );
  return { words: out, folded: [...stray] };
};

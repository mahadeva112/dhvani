/*
 * Balance the lines: the same script, word for word, divided over the lines
 * so a sentence, a clause or a phrase ends where its line does and no line
 * holds more than its time while the next one has room.
 *
 * Sync goes back to the original's time where a line ends a sentence. When a
 * sentence's last words sit at the head of the next line, that next line
 * can't start with its own thought, and the dub runs ahead or behind until
 * the next clean end. Here only the place between two lines moves: onto a
 * comma, a sentence end, or a word known to close its phrase (phraseBreaks.js),
 * and only as far as the words stay near the moment they are said in. No word
 * is changed, added, dropped or reordered.
 *
 * The translation does this to its own lines as it puts them on the cues
 * (naturalTranslation.js); services/lineBalance.ts is the app's way in.
 */
import { cutsPhrase, endsPhrase } from './phraseBreaks.js';

const SENTENCE_END = /[.!?…।॥]+["'”’)\]]*$/u;
const CLAUSE_END = /[,;:،—–]["'”’)\]]*$/u;
/** Words a line's end may move by, either way. */
const REACH = 9;
/** Words may be heard this many seconds from where they were, at most. */
const MOST_SHIFT = 3;
/** A line may hold this much more speech than its time, unless it already held more. */
const FULL = 1.15;
/** Seconds a line may run into the silence after it: ALLOWED_OVERFLOW.phrase in services/fitThresholds.ts. */
const ROOM_AFTER = 0.3;
/** What moving a line's end onto a phrase without a mark costs. */
const PHRASE_MOVE = 0.7;
/**
 * Letters a second a voice says at the least, when the dub was never heard: a
 * script shorter than the original would else pass for a slow voice, and
 * every line for full.
 */
const SLOWEST = 7;

const textOf = (seg) => (seg.textTarget ?? seg.targetText ?? '').trim();
/** Letters in a word. */
export const letters = (word) => (word.normalize('NFC').match(/[\p{L}\p{N}]/gu) || []).length;

/** Lines that may give words to each other: next to each other, by one speaker, with nothing on them words can't move past. */
const runsOf = (segments, keep, from, to) => {
  const runs = [];
  let run = [];
  const close = () => {
    if (run.length > 1) runs.push(run);
    run = [];
  };
  segments.forEach((seg, index) => {
    const text = textOf(seg);
    const line = index + 1;
    // A pause mark, a tag or a place given by hand belongs to the words it is on: that line stays.
    const held = !text || line < from || line > to || keep.has(line) || /[[\]‖]/u.test(text) || Boolean(seg.dubPlace);
    if (held) return close();
    const previous = segments[index - 1];
    if (run.length > 0 && (previous.speaker !== seg.speaker || seg.startTime - previous.endTime > 4 || seg.startTime < previous.startTime)) close();
    const next = segments[index + 1];
    const source = (seg.textSource || seg.originalText || '').trim();
    run.push({
      index,
      text,
      start: seg.startTime,
      end: seg.endTime,
      slot: Math.max(0.2, (next && next.startTime > seg.startTime ? next.startTime : seg.endTime) - seg.startTime),
      // What Sync lets it take before it calls the line long.
      room: Math.max(0.2, seg.endTime - seg.startTime + ROOM_AFTER),
      sourceEnds: (source.match(/[.!?…।]+["'”’)\]]*\s+(?=\S)/gu) || []).length,
    });
  });
  close();
  return runs;
};

/** Sentence ends inside words `from` to `to`, the last word's own not counted. */
const innerEnds = (ends, from, to) => Math.max(0, ends[to - 1] - ends[from]);

/**
 * Divides the script anew. `rate` is letters the dub says a second (from the
 * last dub; worked out from the script when left out). `keep` are lines, by
 * number, that stay as they are; `from` and `to` bound the lines looked at.
 * `language`: of the dub, by name; without it words move only onto marks.
 * `size`: how long a word is to say, in what `rate` counts (letters unless given).
 */
export const balanceLines = (
  segments,
  { rate, keep = [], from = 1, to = segments.length, language = '', size: sizeOf = letters } = {}
) => {
  const edits = [];
  let brokenBefore = 0;
  let brokenAfter = 0;
  for (const run of runsOf(segments, new Set(keep), from, to)) {
    const words = [];
    const was = [0];
    for (const line of run) {
      words.push(...line.text.split(/\s+/));
      was.push(words.length);
    }
    const size = words.map((word) => Math.max(0.5, sizeOf(word)));
    const sum = [0];
    size.forEach((n) => sum.push(sum[sum.length - 1] + n));
    // ends[k]: sentence ends among the first k words.
    const ends = [0];
    words.forEach((word) => ends.push(ends[ends.length - 1] + (SENTENCE_END.test(word) ? 1 : 0)));
    const spoken = run.reduce((total, line) => total + Math.max(0.2, line.end - line.start), 0);
    const perSecond = rate && rate > 0 ? rate : Math.max(SLOWEST, sum[sum.length - 1] / spoken);
    /** When word `k` is said, as the script stands: its line's time, shared out by letters. */
    const said = words.map((_, k) => {
      const n = was.findIndex((at) => at > k) - 1;
      const total = sum[was[n + 1]] - sum[was[n]];
      return run[n].start + ((run[n].end - run[n].start) * (sum[k] - sum[was[n]])) / Math.max(1, total);
    });

    const lineCost = (n, a, b) => {
      const line = run[n];
      const over = (sum[b] - sum[a]) / perSecond - line.slot;
      const overWas = (sum[was[n + 1]] - sum[was[n]]) / perSecond - line.slot;
      if (over > Math.max((FULL - 1) * line.slot, overWas) + 1e-9) return Infinity;
      const fits = Math.min(line.room, line.slot);
      const long = Math.max(0, (sum[b] - sum[a]) / perSecond - fits);
      // With the voice's own pace known, no line that fitted is made too long.
      if (rate > 0 && long > Math.max(0, (sum[was[n + 1]] - sum[was[n]]) / perSecond - fits) + 1e-9) return Infinity;
      return 2 * Math.max(0, over) + 2 * long + 1.5 * Math.max(0, innerEnds(ends, a, b) - line.sourceEnds);
    };
    /** The place between line `n` and the next, before word `b`. */
    const placeCost = (n, b) => {
      const word = words[b - 1];
      const stays = b === was[n + 1];
      const gap = run[n + 1].start - run[n].end;
      const kind = SENTENCE_END.test(word) ? -1 : CLAUSE_END.test(word) ? -0.4 : null;
      if (kind === null) {
        if (stays) return (gap >= 0.3 ? 1 : 0.3) + (cutsPhrase(word, words[b], language) ? 1 : 0);
        // Between bare words only where a phrase surely ends, and only as far as it pays:
        // to get a line back into its time, or a phrase back in one piece.
        if (!endsPhrase(word, words[b], language)) return Infinity;
      } else if (stays) return kind;
      // The words that change lines are heard with the other line: how far that is from where they were.
      const shift = b < was[n + 1] ? run[n + 1].start - said[b] : said[b - 1] - run[n].end;
      if (shift > MOST_SHIFT) return Infinity;
      return (kind ?? PHRASE_MOVE) + 0.2 + 0.4 * Math.max(0, shift);
    };

    // The best division of the whole run: by line, every place its end may go.
    let states = new Map([[0, { cost: 0, path: [0] }]]);
    run.forEach((_, n) => {
      const last = n === run.length - 1;
      const next = new Map();
      const low = last ? words.length : Math.max(1, was[n + 1] - REACH);
      const high = last ? words.length : Math.min(words.length - 1, was[n + 1] + REACH);
      for (let b = low; b <= high; b++) {
        const place = last ? 0 : placeCost(n, b);
        if (place === Infinity) continue;
        for (const [a, state] of states) {
          if (a >= b) continue;
          const cost = state.cost + place + lineCost(n, a, b);
          if (cost < (next.get(b)?.cost ?? Infinity) - 1e-9) next.set(b, { cost, path: [...state.path, b] });
        }
      }
      states = next;
    });
    const cuts = states.get(words.length)?.path ?? was;
    run.forEach((line, n) => {
      const broken = (at) => (innerEnds(ends, at[n], at[n + 1]) > line.sourceEnds ? 1 : 0);
      brokenBefore += broken(was);
      brokenAfter += broken(cuts);
      if (cuts[n] === was[n] && cuts[n + 1] === was[n + 1]) return;
      edits.push({ line: line.index + 1, before: line.text, after: words.slice(cuts[n], cuts[n + 1]).join(' ') });
    });
  }
  // The promise, checked rather than trusted: the script reads the same from first word to last.
  const changed = new Map(edits.map((edit) => [edit.line, edit.after]));
  const script = (pick) => segments.map((seg, i) => pick(seg, i + 1)).join(' ').split(/\s+/).filter(Boolean).join(' ');
  if (script((seg) => textOf(seg)) !== script((seg, line) => changed.get(line) ?? textOf(seg))) throw new Error('The script would not have stayed word for word, so no line was changed.');
  return { edits, brokenBefore, brokenAfter };
};

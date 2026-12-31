/**
 * How far the dub drifts from the original inside its lines.
 *
 * Sync measures a dub line at its first word. But a line is often several
 * cues voiced as one, and its first word can be on time while the last cue is
 * seconds away from what the speaker is saying. Here every cue is measured:
 * from the word the dub starts it with to the moment the original does. The
 * cues are the user's own division of the script, so no word of one language
 * is matched to a word of the other.
 */
const clean = (text) => String(text || '').normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
const round = (seconds) => Math.round(seconds * 1000) / 1000;

/**
 * Each cue of a line: `[{ id, start, end }]`, how many seconds after the
 * original (+) or before it (-) the dub starts and ends it. `words` are the
 * line's words with the times they are heard at on the timeline. A cue whose
 * words can't be told apart in `words` is left out. Words that also say where
 * they are in the line's own samples (`from`, `to`) give each cue its place
 * there too, so it can be found again once the line is moved, split or
 * stretched (services/syncEditModel.ts).
 */
export const cueOffsets = (words, cues) => {
  let cursor = 0;
  const spans = [];
  for (const word of words) {
    const from = cursor;
    cursor += clean(word.text).length;
    if (cursor > from) spans.push({ word, start: word.start, end: word.end, from, to: cursor });
  }
  const offsets = [];
  cursor = 0;
  for (const cue of cues) {
    const from = cursor;
    cursor += clean(cue.textTarget || cue.targetText).length;
    if (cursor === from) continue;
    const first = spans.find((span) => span.to > from);
    const last = spans.findLast((span) => span.from < cursor);
    if (!first || !last) continue;
    const inLine = Number.isFinite(first.word.from) && Number.isFinite(last.word.to);
    offsets.push({
      id: String(cue.id),
      start: round(first.start - cue.startTime),
      end: round(last.end - cue.endTime),
      ...(inLine && { from: round(first.word.from), to: round(last.word.to) }),
    });
  }
  return offsets;
};

/** What a cue's drift costs: nothing up to a sixth of a second, late a little more than early, and no more past four seconds. */
export const driftCost = (seconds) => Math.max(0, Math.min(4, Math.abs(seconds)) - 0.15) * (seconds > 0 ? 1.2 : 1);

/**
 * Every line's cues in one count. `units` are a sync's lines, each with
 * `cueIds` and, where its words are timed, `cueOffsets`. `untimed` are the
 * cues nothing is known of, never counted as on time.
 */
export const driftSummary = (units, tolerance = 0.15) => {
  const cues = units.reduce((sum, unit) => sum + unit.cueIds.length, 0);
  const offsets = units.flatMap((unit) => unit.cueOffsets || []).map((cue) => cue.start);
  const sizes = offsets.map(Math.abs).sort((a, b) => a - b);
  const at = (share) => (sizes.length ? round(sizes[Math.min(sizes.length - 1, Math.floor(sizes.length * share))]) : 0);
  const over = (seconds) => sizes.filter((size) => size > seconds).length;
  return {
    cues,
    timed: offsets.length,
    untimed: cues - offsets.length,
    onTime: sizes.filter((size) => size <= tolerance + 1e-6).length,
    median: at(0.5),
    p90: at(0.9),
    max: at(1),
    overHalf: over(0.5),
    overOne: over(1),
    overTwo: over(2),
    cost: offsets.length ? round(offsets.reduce((sum, offset) => sum + driftCost(offset), 0) / offsets.length) : 0,
  };
};

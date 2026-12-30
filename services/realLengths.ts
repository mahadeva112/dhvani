import { ALLOWED_OVERFLOW, LENGTHEN_FILL, SUGGESTION_MARGIN, TIGHT_SHARE, isShortSpeech } from './fitThresholds.ts';
import { letterCount } from './linePlaces.ts';
import type { ExpertLine, SyncPreview, SyncPreviewUnit, SyncReport, SyncUnitReport } from './syncService.ts';

/**
 * Lines the voice has already read, at the length it really took.
 *
 * The preview guesses every line from its words, and no guess is better than
 * the voice is steady: the same words read twice differ by about 6%. A line
 * whose words haven't changed since the last Sync needs none: Sync measured
 * it. Such a line gets that length, and in the Expert estimate its words where
 * they were heard; every other line keeps its estimate.
 */

/** Whose voice a line is read by now, and how: a line voiced otherwise is a guess again. */
export interface VoiceNow {
  voiceId: string | null | undefined;
  /** What sets the voice's pace (voiceRateKey); not given, or not kept with the report, the voice alone tells. */
  readAs?: string;
}

/** A line of the report as it can stand for the same line now: voiced whole, the same cues and words. */
const heardLine = (unit: SyncPreviewUnit, said: SyncUnitReport | undefined): said is SyncUnitReport =>
  Boolean(said) &&
  !said!.silent &&
  !said!.cutOff &&
  said!.speech > 0 &&
  said!.text.trim() === unit.text.trim() &&
  // Read with other commas than it would be now, it would not be as long.
  (said!.voiceCommas || []).join() === (unit.voiceCommas || []).join() &&
  said!.cueIds.length === unit.cueIds.length &&
  said!.cueIds.every((id, i) => String(id) === String(unit.cueIds[i]));

/**
 * Seconds a voiced line lasts once placed, at the voice's own speed: what was
 * left of the read when its pauses were cut, less what Sync closed its pieces
 * up by. The time its cuts were opened up by isn't the line's (withLinePlaces
 * adds that), nor is a stretch by the user (withLineRates puts it back).
 */
const lengthOf = (said: SyncUnitReport) => {
  const placed = said.placedStart !== null && said.placedEnd !== null ? said.placedEnd - said.placedStart : 0;
  return (placed > 0 ? Math.min(said.speech, placed) : said.speech) * (said.stretched && said.stretched > 0 ? said.stretched : 1);
};

/** Words heard further from the read's own length than this belong to another take of the line. */
const SAME_READ_SECONDS = 0.6;

/** The estimate's words where the voice said them, from the line's first; null where the two aren't word for word. */
const wordsHeard = (words: ExpertLine['words'], said: SyncUnitReport): ExpertLine['words'] | null => {
  const heard = (said.readWords || []).filter(([text, start, end]) => letterCount(text) > 0 && end >= start);
  if (!heard.length || !words.length) return null;
  const origin = heard[0][1];
  if (said.read && Math.abs(heard[heard.length - 1][2] - origin - said.read) > SAME_READ_SECONDS) return null;
  const out: ExpertLine['words'] = [];
  let k = 0;
  for (const word of words) {
    const letters = letterCount(word.text);
    if (!letters) return null;
    const first = k;
    let through = 0;
    while (k < heard.length && through < letters) through += letterCount(heard[k++][0]);
    if (through !== letters) return null;
    out.push({ ...word, start: heard[first][1] - origin, end: heard[k - 1][2] - origin });
  }
  return k === heard.length ? out : null;
};

/**
 * The preview with every line the last Sync voiced, unchanged since, at its
 * real length (`real`), judged again against its slot. `voiceOf` gives the
 * voice a speaker is dubbed in now. Runs after the Expert estimate and before
 * trims, stretches and places, which build on a line's length.
 */
export const withRealLengths = (
  preview: SyncPreview | null,
  report: Pick<SyncReport, 'units' | 'readAs'> | null | undefined,
  voiceOf: (speaker?: string | null) => VoiceNow
): SyncPreview | null => {
  if (!preview || !report?.units?.length) return preview;
  const saidByKey = new Map(report.units.map((said) => [said.key, said]));
  const allowed = ALLOWED_OVERFLOW[preview.precision] ?? ALLOWED_OVERFLOW.phrase;
  let changed = false;
  const units = preview.units.map((unit): SyncPreviewUnit => {
    const said = saidByKey.get(unit.key);
    if (!heardLine(unit, said)) return unit;
    const now = voiceOf(unit.speaker);
    if (said.voiceId && now.voiceId && said.voiceId !== now.voiceId) return unit;
    const readAs = said.voiceId ? report.readAs?.[said.voiceId] : undefined;
    if (readAs && now.readAs && readAs !== now.readAs) return unit;
    changed = true;
    const estimate = lengthOf(said);
    const read = Math.max(estimate, said.read ?? said.speech);
    const overflow = estimate - unit.slot;
    const short = isShortSpeech(estimate, unit.spoken);
    const status = overflow > allowed ? 'long' : estimate > unit.slot * TIGHT_SHARE ? 'tight' : short ? 'short' : 'fits';
    const chars = unit.text.length;
    const targetChars =
      status === 'short'
        ? Math.max(chars + 1, Math.floor((chars / Math.max(0.1, estimate)) * Math.min(unit.spoken * LENGTHEN_FILL, unit.slot * SUGGESTION_MARGIN)))
        : Math.max(1, Math.floor(chars * Math.min(1, unit.slot / Math.max(0.1, estimate)) * SUGGESTION_MARGIN));
    const guessed = unit.estimate;
    return {
      ...unit,
      real: true,
      read,
      estimate,
      overflow: Math.max(0, overflow),
      underflow: status === 'short' ? Math.max(0, unit.spoken - estimate) : 0,
      status,
      targetChars,
      ...(unit.expert && { expert: expertAt(unit.expert, said, estimate, guessed, unit.slot) }),
    };
  });
  if (!changed) return preview;
  const count = (status: SyncPreviewUnit['status']) => units.filter((u) => u.status === status).length;
  return {
    ...preview,
    units,
    summary: {
      ...preview.summary,
      fits: count('fits') + count('short'),
      tight: count('tight'),
      long: count('long'),
      short: count('short'),
      maxOverflow: units.reduce((max, u) => (u.status === 'long' ? Math.max(max, u.overflow) : max), 0),
    },
  };
};

/** The Expert line at the length it was heard at: no range any more, its words and lips where they fall in it, its syllables counted against the slot at that pace. */
const expertAt = (line: ExpertLine, said: SyncUnitReport, estimate: number, guessed: number, slot: number): ExpertLine => {
  const scale = guessed > 0 ? estimate / guessed : 1;
  const heard = wordsHeard(line.words, said);
  const span = heard ? heard[heard.length - 1].end : 0;
  const words = heard && span > 0 ? heard.map((w) => ({ ...w, start: (w.start * estimate) / span, end: (w.end * estimate) / span })) : line.words.map((w) => ({ ...w, start: w.start * scale, end: w.end * scale }));
  const holds = estimate > 0 ? Math.floor((slot * SUGGESTION_MARGIN * line.syllables) / estimate) : line.syllables;
  const over = estimate > slot * TIGHT_SHARE;
  return {
    ...line,
    low: estimate,
    high: estimate,
    words,
    dubLips: line.dubLips.map((t) => t * scale),
    cut: over ? Math.max(1, line.syllables - holds) : 0,
    room: over ? 0 : Math.max(0, holds - line.syllables),
  };
};

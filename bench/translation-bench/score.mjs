/**
 * Scores for the translation bench, kept pure so they can be tested: what a
 * clip's run measured, and the gate that says whether a change made any of
 * it worse than the run it is compared with (2026-12-13: "nothing may get
 * worse, everything better").
 */

/** How much worse a number may get before the gate calls it worse. */
export const GATE = {
  /** Meaning: not one more lost word, not one more lost "not". */
  meaningLost: 0,
  negationLost: 0,
  /** Length: percentage points over the budget, across the clip. */
  lengthPct: 2,
  /** Time: share slower than before (model time varies run to run). */
  secondsShare: 0.15,
  /** Sentences that read like English. */
  englishShaped: 0,
};

/** One clip's scores in one mode, from the sentences it wrote and the judge's read of them. */
export const scoreRun = ({ units, seconds, judged, negationLost, doubts = 0 }) => {
  const sized = units.filter((u) => u.syllables);
  const budget = sized.reduce((sum, u) => sum + u.syllables, 0);
  const said = sized.reduce((sum, u) => sum + u.said, 0);
  const sentences = Array.isArray(judged?.sentences) ? judged.sentences : [];
  const lostWords = sentences.flatMap((s) => (Array.isArray(s?.words) ? s.words : []).filter((w) => w && w.same === false && String(w.english ?? '').trim()).map((w) => String(w.english).trim()));
  const shaped = sentences.filter((s) => String(s?.englishShaped ?? '').trim() && !/^(none|nothing|n\/a)\.?$/i.test(String(s.englishShaped).trim())).length;
  return {
    sentences: units.length,
    seconds: Math.round(seconds * 10) / 10,
    lengthPct: budget ? Math.round(((said - budget) / budget) * 1000) / 10 : 0,
    meaningLost: lostWords.length,
    lostWords,
    negationLost,
    englishShaped: shaped,
    doubts,
  };
};

/**
 * Every place `now` is worse than `before` by more than the gate allows,
 * clip by clip and mode by mode. Empty means the change may ship.
 */
export const gate = (before, now) => {
  const worse = [];
  for (const [key, run] of Object.entries(now)) {
    const was = before[key];
    if (!was) continue;
    if (run.meaningLost - was.meaningLost > GATE.meaningLost) worse.push(`${key}: meaning lost ${was.meaningLost} → ${run.meaningLost}`);
    if (run.negationLost - was.negationLost > GATE.negationLost) worse.push(`${key}: "not" lost ${was.negationLost} → ${run.negationLost}`);
    if (Math.abs(run.lengthPct) - Math.abs(was.lengthPct) > GATE.lengthPct) worse.push(`${key}: length ${was.lengthPct}% → ${run.lengthPct}%`);
    if (was.seconds > 0 && (run.seconds - was.seconds) / was.seconds > GATE.secondsShare) worse.push(`${key}: time ${was.seconds} s → ${run.seconds} s`);
    if (run.englishShaped - was.englishShaped > GATE.englishShaped) worse.push(`${key}: English-shaped ${was.englishShaped} → ${run.englishShaped}`);
  }
  return worse;
};

/** A plain table of the scores, one row per clip and mode, with the run compared beside each number. */
export const table = (now, before = null) => {
  const cell = (key, field, unit = '') => {
    const v = now[key][field];
    const w = before?.[key]?.[field];
    return w === undefined ? `${v}${unit}` : `${w}${unit} → ${v}${unit}`;
  };
  const rows = Object.keys(now).map((key) => `| ${key} | ${cell(key, 'meaningLost')} | ${cell(key, 'negationLost')} | ${cell(key, 'lengthPct', '%')} | ${cell(key, 'englishShaped')} | ${cell(key, 'seconds', ' s')} | ${now[key].doubts} |`);
  return ['| clip · mode | meaning lost | "not" lost | length vs budget | English-shaped | time | doubts |', '|---|---|---|---|---|---|---|', ...rows].join('\n');
};

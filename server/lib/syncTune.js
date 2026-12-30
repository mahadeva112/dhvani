/**
 * Best sync: which join settings place this dub closest to the original.
 *
 * A dub's takes are kept, so the same takes can be placed again with other
 * settings, as often as needed, without voicing or paying for anything. This
 * tries settings on the real takes: the ones the dub was made with first,
 * then each length preset, then one setting at a time from the best so far,
 * until none helps. Each try is measured cue by cue (syncDrift.js), not
 * estimated.
 *
 * Only settings that say where silence goes are tried (TUNED). Settings that
 * change the voice's sound, its takes, or how the words of one phrase are
 * held together stay as the user has them: a dub is not in sync for being
 * chopped up. A try is refused outright when it makes anything worse that a
 * listener hears at once: lines over each other, a line gone, fewer cues on
 * time, the dub running past the video.
 */
import { resolveJoinSettings } from './syncSettings.js';
import { syncJoinPreset } from './joinPresets.js';

/** The settings tried one at a time, each with the values tried. In order: what moves a dub most comes first. */
export const TUNED = Object.freeze({
  sourceCutMaxInsert: [0.4, 0.7, 1],
  sourceCutMinPause: [0.3, 0.5, 0.8],
  fillUnder: [0.75, 0.85, 0.95],
  spreadMax: [0.4, 0.8, 1.2],
  gapShare: [0.15, 0.3, 0.5, 0.8],
  chunkGapShare: [0.25, 0.5, 0.75, 1],
  maxChunkGap: [0.7, 1, 2, 3],
  minGap: [0.09, 0.12, 0.18, 0.25],
  speakerGap: [0.18, 0.25],
  stopGap: [0.2, 0.25, 0.4],
  commaGap: [0.14, 0.18, 0.25],
  anchorWeight: [1, 3, 6],
  unmatchedPause: [0.12, 0.15, 0.25],
  maxPauseTake: [0.4, 0.6, 0.7],
  tightMinPause: [0.1, 0.15],
});

/** Long pauses kept clear: these change which cues are voiced together, so on a dub voiced line by line they may need new takes. */
export const PAUSE_GUARDS = Object.freeze([
  { preserveLongPauses: true, protectedPause: 0.6 },
  { preserveLongPauses: true, protectedPause: 0.9 },
  { preserveLongPauses: true, protectedPause: 1.2 },
  { preserveLongPauses: false },
]);

const PRESETS = ['short', 'natural', 'long', 'vlong'];

/** A try must beat the best so far by this share of it, or the settings stay: a change nobody hears isn't worth making. */
export const LEAST_GAIN = 0.01;
/** Tries at most, and seconds at most; the first run always finishes. */
export const MOST_TRIES = 100;
export const MOST_SECONDS = 240;
/** On top of those, for taking back what no longer helps: settings changed for nothing are never left in for want of time. */
const TIDY_TRIES = 15;
const TIDY_SECONDS = 60;

const cuesOf = (units, test) => units.reduce((sum, unit) => sum + (test(unit) ? unit.cueIds.length : 0), 0);

/** What one try came to: a report of runSync in a few numbers, counted in cues, as other settings make other lines. */
export const scoreOf = (report) => {
  const { summary, units, mix } = report;
  const { drift } = summary;
  const cues = Math.max(1, drift.cues);
  const tooLong = cuesOf(units, (unit) => unit.exceeded);
  const conflicts = cuesOf(units, (unit) => unit.timingConflict);
  // Lines whose own first word is off: heard at once, after a pause, so it weighs as much as a cue a second off.
  const startsOff = cuesOf(units, (unit) => unit.inSync === false && !unit.silent);
  return {
    // Drift is what it is about; a line that doesn't fit or can't keep its limits costs a little on top.
    cost: drift.cost + startsOff / cues + (0.5 * tooLong) / cues + (0.25 * conflicts) / cues + (0.1 * summary.tightJoins) / cues,
    drift,
    tooLong,
    startsOff,
    conflicts,
    tightJoins: summary.tightJoins,
    overlaps: summary.overlaps,
    selfOverlaps: mix?.selfOverlaps ?? 0,
    silent: cuesOf(units, (unit) => unit.silent),
    endsPast: summary.endsPastVideo,
  };
};

/** Why a try may not be used, however well it scores, or null when it may. `base` is the dub as it is. */
export const refusal = (score, base) => {
  if (score.overlaps > base.overlaps || score.selfOverlaps > base.selfOverlaps) return 'lines over each other';
  if (score.silent > base.silent) return 'a line gone';
  if (score.drift.untimed > base.drift.untimed) return 'lines whose words are not timed';
  // One cue in a hundred may trade a tenth of a second for the ones that were seconds away.
  if (score.drift.onTime < base.drift.onTime - Math.floor(base.drift.cues / 100)) return 'fewer cues on time';
  if (score.drift.overTwo > base.drift.overTwo) return 'more cues far off';
  // The inside of the lines is never bought with their beginnings: no more lines starting late than cues brought back from far off.
  if (score.startsOff - base.startsOff > Math.max(0, base.drift.overOne - score.drift.overOne) / 4) return 'more lines starting off time';
  if (score.endsPast > base.endsPast + 0.1) return 'the dub ends after the video';
  return null;
};

const changed = (from, to) => Object.keys(to).filter((key) => from[key] !== to[key]);

/**
 * Finds the best settings. `join` is what the dub was made with, `also` more
 * settings to try (what the project is set to now). `tryJoin(join)` places
 * the dub with settings and returns runSync's report; it throws an error with
 * code `would_voice` when that needs a take the dub doesn't have.
 *
 * Returns `{ join, changes, before, after, tries, refused, needsVoice, stopped }`:
 * `join` is the settings to use (the ones given when nothing beat them),
 * `changes` `[{ key, from, to }]`, `needsVoice` the tries that would have
 * cost credits and were not made, `stopped` 'done', 'tries' or 'time'.
 */
export const tuneSync = async ({ join, also = [] }, tryJoin, { onProgress = () => {}, checkCancelled = () => {}, now = Date.now, mostTries = MOST_TRIES, mostSeconds = MOST_SECONDS } = {}) => {
  const start = resolveJoinSettings(join);
  const started = now();
  // Every try by its settings: its score, or null when it needed a take the dub doesn't have.
  const seen = new Map();
  const refused = {};
  let tries = 0;
  let needsVoice = 0;
  let stopped = 'done';

  const run = async (settings) => {
    checkCancelled();
    const name = JSON.stringify(settings);
    if (seen.has(name)) return seen.get(name);
    seen.set(name, null);
    tries++;
    const score = scoreOf(await tryJoin(settings));
    seen.set(name, score);
    onProgress({ tries, mostTries: Math.max(tries, mostTries) });
    return score;
  };
  const before = await run(start);
  let best = { join: start, score: before };

  const spent = () => {
    if (tries >= mostTries) stopped = 'tries';
    else if ((now() - started) / 1000 >= mostSeconds) stopped = 'time';
    return stopped !== 'done';
  };
  /** Tries `changes` on the best so far; true when it is the best now. */
  const attempt = async (changes) => {
    const settings = resolveJoinSettings({ ...best.join, ...changes });
    if (seen.has(JSON.stringify(settings)) || spent()) return false;
    let score;
    try {
      score = await run(settings);
    } catch (error) {
      if (error?.code !== 'would_voice') throw error;
      needsVoice++;
      return false;
    }
    const why = refusal(score, before);
    if (why) {
      refused[why] = (refused[why] || 0) + 1;
      return false;
    }
    if (!(score.cost < best.score.cost * (1 - LEAST_GAIN))) return false;
    best = { join: settings, score };
    return true;
  };

  for (const settings of also) await attempt(settings);
  for (const preset of PRESETS) {
    const table = syncJoinPreset(preset);
    await attempt(Object.fromEntries(Object.keys(TUNED).map((key) => [key, table[key]])));
  }
  for (let gained = true; gained && !spent(); ) {
    gained = false;
    for (const guard of PAUSE_GUARDS) if (await attempt(guard)) gained = true;
    for (const [key, values] of Object.entries(TUNED)) {
      for (const value of values) if (best.join[key] !== value && (await attempt({ [key]: value }))) gained = true;
    }
  }

  // A setting that no longer earns its place goes back to what the user had.
  for (const key of changed(start, best.join)) {
    const settings = resolveJoinSettings({ ...best.join, [key]: start[key] });
    const over = tries >= mostTries + TIDY_TRIES || (now() - started) / 1000 >= mostSeconds + TIDY_SECONDS;
    if (over && !seen.has(JSON.stringify(settings))) continue;
    try {
      const score = await run(settings);
      if (score && !refusal(score, before) && score.cost <= best.score.cost * (1 + LEAST_GAIN / 4)) best = { join: settings, score };
    } catch (error) {
      if (error?.code !== 'would_voice') throw error;
    }
  }

  return {
    join: best.join,
    changes: changed(start, best.join).map((key) => ({ key, from: start[key], to: best.join[key] })),
    before,
    after: best.score,
    tries,
    refused,
    needsVoice,
    stopped,
  };
};

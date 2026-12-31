/**
 * Takes from the dub: a sync built from the Final dub's own audio.
 *
 * Voicing every line again for a sync makes new takes, and a new take never
 * sounds quite like the dub the user already heard and liked. So where the
 * dub is still what the script says, each line is cut out of the dub instead:
 * the dub is force-aligned with the script it was voiced from (ElevenLabs
 * forced alignment gives every word's time), each cue gets the time its words
 * take, and a line is cut at the quietest point between its words and its
 * neighbours'. Only lines whose words changed since the dub are voiced again.
 *
 * The cut copies the dub's samples untouched: no fade, gain or resample.
 */

import { silenceLevel } from './syncRender.js';

const TAG = /\[[^\]\n]{1,120}\]/g;

/** The letters and digits of a text, as forced alignment hears them: no tags, punctuation or spacing. */
export const lettersOf = (text) =>
  String(text || '')
    .replace(TAG, ' ')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, '');

/** The script the dub says, for forced alignment: the cues' words with any tags taken out. */
export const alignmentText = (cues) =>
  cues
    .map((cue) => String(cue.text || '').replace(TAG, ' '))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * The time each cue takes in the dub, from forced-alignment `words`
 * (`[{ text, start, end }]`, seconds) and the dubbed `cues` (`[{ id, text }]`
 * in spoken order). Words are matched to cues letter by letter, so spacing and
 * punctuation don't matter. Returns a Map of cue id → `{ start, end }`, or
 * null when the words don't spell out the script (the dub says something else).
 */
export const cueSpans = (words, cues) => {
  const owner = [];
  let script = '';
  cues.forEach((cue, c) => {
    const letters = lettersOf(cue.text);
    script += letters;
    for (let k = 0; k < letters.length; k++) owner.push(c);
  });
  if (!script) return null;

  const spans = new Map();
  let at = 0;
  for (const word of Array.isArray(words) ? words : []) {
    const letters = lettersOf(word?.text);
    if (!letters) continue;
    if (script.slice(at, at + letters.length) !== letters) return null;
    const start = Number(word.start);
    const end = Number(word.end);
    if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
      for (const c of new Set(owner.slice(at, at + letters.length))) {
        const id = String(cues[c].id);
        const span = spans.get(id);
        spans.set(id, span ? { start: Math.min(span.start, start), end: Math.max(span.end, end) } : { start, end });
      }
    }
    at += letters.length;
  }
  return at === script.length ? spans : null;
};

/** A word aligned to no longer than this was not heard: the shortest spoken ones take several times it. */
const UNHEARD_WORD_SECONDS = 0.03;
/** This many such words in a row were not read; one alone happens in a good read (a "that" run into its neighbour). */
const UNHEARD_RUN_WORDS = 2;
/** Forced alignment's own doubt about a word: about 1 for one that was said, 5 and up for one that wasn't, whatever time it was given. */
const UNHEARD_LOSS = 5;
/** Words in a row that got no time count only when their doubt is at least this on average: two short ones may be run together. */
const UNHEARD_RUN_LOSS = 3;

/**
 * The cues the dub does not say in full, as a Set of ids. A read can come back
 * short: on 2026-12-31 a passage of 2,430 letters stopped 149 words before its
 * end. Forced alignment still gives every word a time, so the words that are
 * missing are squeezed into no time at all, one after another, where the read
 * stopped (one among them may be given the silence there). A cue with any of them must be voiced again: cut from the dub it
 * would be silence, or lack its last words. `words` and `cues` as for cueSpans,
 * which has already found that they spell the same script. In 1,848 stored
 * alignments (43,600 words) this found that read and nothing else.
 */
export const unreadCues = (words, cues) => {
  const owner = [];
  for (const cue of cues) for (let k = lettersOf(cue.text).length; k > 0; k--) owner.push(String(cue.id));
  const unread = new Set();
  let at = 0;
  /** The words not heard so far, one after another. */
  let run = [];
  const close = () => {
    const losses = run.map((word) => word.loss).filter(Number.isFinite);
    const doubted = losses.length === 0 || losses.reduce((sum, loss) => sum + loss, 0) / losses.length >= UNHEARD_RUN_LOSS;
    if (run.length >= UNHEARD_RUN_WORDS && doubted && run.some((word) => word.short)) for (const word of run) for (const id of word.ids) unread.add(id);
    run = [];
  };
  for (const word of Array.isArray(words) ? words : []) {
    const letters = lettersOf(word?.text);
    if (!letters) continue;
    const ids = new Set(owner.slice(at, at + letters.length));
    at += letters.length;
    const short = Number(word.end) - Number(word.start) <= UNHEARD_WORD_SECONDS;
    const loss = Number(word.loss ?? NaN);
    if (short || loss >= UNHEARD_LOSS) run.push({ ids, loss, short });
    else close();
  }
  close();
  return unread;
};

/** Length of the window the quietest cut point is looked for with. */
const QUIET_WINDOW_SECONDS = 0.01;

/** How far before a first line, or after a last one, the cut may reach. */
const OPEN_EDGE_SECONDS = { before: 0.5, after: 1 };

/** The sample at the middle of the quietest window between `from` and `to` (sample indexes). */
export const quietestPoint = (samples, from, to, window) => {
  const a = Math.max(0, Math.min(samples.length, Math.round(from)));
  const b = Math.max(a, Math.min(samples.length, Math.round(to)));
  if (b - a <= window) return Math.round((a + b) / 2);
  let energy = 0;
  for (let i = a; i < a + window; i++) energy += samples[i] * samples[i];
  let best = energy;
  let bestAt = a;
  for (let i = a + window; i < b; i++) {
    energy += samples[i] * samples[i] - samples[i - window] * samples[i - window];
    // Ties go to the later window, nearer the middle of a silent gap.
    if (energy <= best) {
      best = energy;
      bestAt = i - window + 1;
    }
  }
  return bestAt + Math.floor(window / 2);
};

/**
 * How far forced alignment's word edges may be off (tens of milliseconds):
 * the pause between two lines is looked for this far past them either way,
 * as a continuous retake's is (syncTakes.js continuousCut).
 */
export const EDGE_SLOP_SECONDS = 0.08;

/** The shortest silence a line is cut in: shorter quiet is a word's own (a stop before its burst), not a pause. */
export const MIN_CUT_SILENCE_SECONDS = 0.02;

/** Hop of the frames silence is looked for in. */
const SILENCE_HOP_SECONDS = 0.005;

/**
 * Where to cut between two words, as a sample index: inside the silence
 * between `from` and `to` (sample indexes, the aligned edges and the slop
 * around them), or null when there is none at least MIN_CUT_SILENCE_SECONDS
 * long. A frame is silent when its peak is at most `quiet` (linear). Of the
 * silent runs, one that reaches the gap forced alignment found (`gapFrom`,
 * `gapTo`) wins over one that doesn't, then the longest; the cut is at its
 * quietest point.
 */
export const silentCut = (samples, from, to, { quiet, sampleRate, gapFrom = from, gapTo = to }) => {
  const a = Math.max(0, Math.min(samples.length, Math.floor(from)));
  const b = Math.max(a, Math.min(samples.length, Math.ceil(to)));
  const hop = Math.max(1, Math.round(SILENCE_HOP_SECONDS * sampleRate));
  const minRun = Math.max(1, Math.round(MIN_CUT_SILENCE_SECONDS * sampleRate));
  const runs = [];
  let runStart = -1;
  for (let i = a; i < b; i += hop) {
    const stop = Math.min(b, i + hop);
    let peak = 0;
    for (let j = i; j < stop; j++) peak = Math.max(peak, Math.abs(samples[j]));
    if (peak <= quiet) {
      if (runStart < 0) runStart = i;
    } else if (runStart >= 0) {
      runs.push({ start: runStart, end: i });
      runStart = -1;
    }
  }
  if (runStart >= 0) runs.push({ start: runStart, end: b });
  const long = runs.filter((run) => run.end - run.start >= minRun);
  if (!long.length) return null;
  const reaches = (run) => run.end >= Math.floor(gapFrom) && run.start <= Math.ceil(gapTo);
  const best = long.reduce((pick, run) => {
    if (reaches(run) !== reaches(pick)) return reaches(run) ? run : pick;
    return run.end - run.start > pick.end - pick.start ? run : pick;
  });
  const window = Math.max(1, Math.round(QUIET_WINDOW_SECONDS * sampleRate));
  return quietestPoint(samples, best.start, best.end, window);
};

/**
 * Each sync unit's take cut from the dub, or null for a unit that must be
 * voiced again. `units` as buildSyncUnits gives them; `spans` from cueSpans;
 * `usable(cueId)` says whether a cue still reads as it did in the dub;
 * `samples` the dub at `sampleRate`. A unit is cut only when every cue in it
 * is usable and placed in the dub, and only in silence: forced alignment's
 * word edges are coarse, so each cut is looked for a little past them
 * (EDGE_SLOP_SECONDS), and a line the voice ran straight into or out of, with
 * no silence to cut in, is voiced again on its own (`noPause(i)` is told)
 * rather than cut through a word. `quiet` is the level (linear) at or below
 * which the dub is silent. `onCut(i, from)` is told the sample a unit is cut from.
 */
export const cutDubTakes = ({ units, spans, usable, samples, sampleRate, quiet = silenceLevel(samples, sampleRate), noPause, onCut }) => {
  const all = [...spans.entries()].map(([id, span]) => ({ id, ...span }));
  const slop = EDGE_SLOP_SECONDS;
  const at = (seconds) => seconds * sampleRate;
  return units.map((unit, i) => {
    const ids = unit.cueIds.map(String);
    if (!ids.every((id) => spans.has(id) && usable(id))) return null;
    const own = new Set(ids);
    const start = Math.min(...ids.map((id) => spans.get(id).start));
    const end = Math.max(...ids.map((id) => spans.get(id).end));
    // The neighbours: the line heard last before this one ends, and the one heard first after it starts.
    let prev = null;
    let next = null;
    for (const span of all) {
      if (own.has(span.id)) continue;
      if (span.start < start) {
        if (!prev || Math.min(span.end, start) > Math.min(prev.end, start)) prev = span;
      } else if (!next || Math.max(span.start, end) < Math.max(next.start, end)) next = span;
    }
    const mid = (start + end) / 2;
    let from;
    if (prev) {
      const gapFrom = Math.min(prev.end, start);
      const gapTo = Math.max(prev.end, start);
      from = silentCut(samples, at(Math.max(prev.start, gapFrom - slop)), at(Math.min(mid, gapTo + slop)), {
        quiet,
        sampleRate,
        gapFrom: at(gapFrom),
        gapTo: at(gapTo),
      });
    } else from = Math.max(0, Math.round(at(start - OPEN_EDGE_SECONDS.before)));
    let to;
    if (next) {
      const gapFrom = Math.min(end, next.start);
      const gapTo = Math.max(end, next.start);
      to = silentCut(samples, at(Math.max(mid, gapFrom - slop)), at(Math.min(next.end, gapTo + slop)), {
        quiet,
        sampleRate,
        gapFrom: at(gapFrom),
        gapTo: at(gapTo),
      });
    } else to = Math.min(samples.length, Math.round(at(end + OPEN_EDGE_SECONDS.after)));
    if (from === null || to === null || to <= from) {
      noPause?.(i);
      return null;
    }
    onCut?.(i, from);
    return samples.slice(from, to);
  });
};

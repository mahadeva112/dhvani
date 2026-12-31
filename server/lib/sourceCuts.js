/**
 * Cut at the original's pauses (join.cutAtSourcePauses): where in a dub line
 * the original speaker paused, and where in its voice Sync may cut it there
 * without it sounding cut.
 *
 * A dub line is often read straight through where the speaker paused, and
 * then Chunk sync has no silence to split it at: everything after the pause
 * comes in early. Translation marks each pause in the line it writes
 * (`pausedTarget`, see translationPauses.js), and cues joined into one line
 * meet where the speaker stopped between them, so the word each pause follows
 * is known. Sync cuts the take there, as it does the user's own cuts (S on
 * Review's dub lane), and the part after it starts where the speaker starts
 * again.
 *
 * Sound first (soundFirstCut): the voice's own pause there is used when it
 * has one, and Match source pauses leaves that pause as long as the original's
 * (pausesKeptAt); else the line is cut only after a comma or sentence end, where the
 * sound dips between the two words. Elsewhere it is left as it is. The voice
 * is never changed: only the silence between the parts.
 */

import { MAX_PAUSE_SECONDS, MIN_PAUSE_SECONDS, PAUSE_MARK, stripPauses } from './linePauses.js';
import { TRANSLATION_PAUSE_SECONDS } from './translationPauses.js';

/** The pause a cut at a pause stands for is at least this long in the original (the default; see syncSettings.js). */
export const SOURCE_CUT_MIN_PAUSE = TRANSLATION_PAUSE_SECONDS;

/** Between the words around a cut with no pause of the voice's own, the sound dips at least this far below the line's speech. */
export const QUIET_DROP_DB = 20;
/** ... or below this level, in dBFS, however quiet the line. */
export const QUIET_FLOOR_DB = -45;

/** Quiet at least this long between two words is a pause of the voice's, comma or not; less is a word gap. */
export const VOICE_PAUSE_SECONDS = 0.15;
/** The part after such a pause starts this far before its first sound. */
const PART_LEAD_SECONDS = 0.01;
/** The window a dip is measured over. */
const QUIET_WINDOW_SECONDS = 0.01;
/** A chunk boundary this close to a word's edge still falls between the two words. */
const EDGE_SECONDS = 0.02;

const clean = (text) => String(text || '').normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const hasWord = (text) => /[\p{L}\p{N}]/u.test(String(text ?? ''));
const cueText = (cue) => String(cue?.textTarget || cue?.targetText || '').trim();

/** The cue's line with the speaker's pauses its translation kept, while the cue still says that translation. */
const pausedText = (cue) => {
  const paused = String(cue?.sourcePauseText || cue?.pausedTarget || '').trim();
  return paused && stripPauses(paused) === cueText(cue) ? paused : null;
};

const timedWords = (cue) =>
  (Array.isArray(cue?.words) ? cue.words : []).filter((word) => hasWord(word?.text) && finite(word.start) && finite(word.end) && word.end >= word.start);

/** Each pause inside the cue's original, in order (as cuePauses finds them): how long it is and where the speech starts again. */
const pausesIn = (cue) => {
  const words = timedWords(cue);
  const out = [];
  for (let w = 1; w < words.length; w++) {
    const gap = words[w].start - words[w - 1].end;
    if (gap >= TRANSLATION_PAUSE_SECONDS) out.push({ seconds: gap, resume: words[w].start });
  }
  return out;
};

/** A pause's length as its mark is written (`[pause 0.5s]`, normalizePauses). */
const markedSeconds = (seconds) => Math.min(MAX_PAUSE_SECONDS, Math.max(MIN_PAUSE_SECONDS, Math.round(seconds * 10) / 10));

/**
 * Which of the original's `pauses` each mark (its seconds, in order) is for:
 * its index, or null where that isn't certain. As many marks as pauses go one
 * for one. Fewer (Mark pauses left out a pause it found no place for) go by
 * their lengths, in order: a mark is matched only when the earliest and the
 * latest way of fitting all of them put it on the same pause.
 */
export const pausesOfMarks = (marks, pauses) => {
  if (marks.length === pauses.length) return marks.map((_, k) => k);
  if (marks.length > pauses.length) return marks.map(() => null);
  const fits = (mark, pause) => Math.abs(mark - markedSeconds(pause.seconds)) < 0.051;
  const first = [];
  for (let k = 0, p = 0; k < marks.length; k++, p++) {
    while (p < pauses.length && !fits(marks[k], pauses[p])) p++;
    if (p >= pauses.length) return marks.map(() => null);
    first.push(p);
  }
  const last = [];
  for (let k = marks.length - 1, p = pauses.length - 1; k >= 0; k--, p--) {
    while (p >= 0 && !fits(marks[k], pauses[p])) p--;
    last[k] = p;
  }
  return first.map((p, k) => (p === last[k] ? p : null));
};

/**
 * The cuts at the original's pauses in a dub line of `cues` saying `text`,
 * as `[{ letters, seconds, resume }]`: `letters` of the line said before the
 * pause (counted as chunkSync's cutPoints counts them), `seconds` how long the
 * speaker paused and `resume` where the speaker starts again, or null where
 * that isn't known for certain. Between two cues of the line that is the next
 * cue's first word; inside a cue, its translation's pause marks, while the cue
 * says that translation, each matched to its pause (pausesOfMarks). Pauses
 * shorter than `minPause` and the letters in `skip` (cuts the user turned
 * off on Review's dub lane) are left out. A cut is `sure` when its cue is set
 * to Cut at pauses (cutEveryPause): made even where the voice reads on.
 */
export const sourcePauseCuts = (cues, text, { minPause = SOURCE_CUT_MIN_PAUSE, skip = [] } = {}) => {
  const sorted = (cues || []).filter((cue) => cue && cueText(cue) && finite(cue.startTime) && finite(cue.endTime)).sort((a, b) => a.startTime - b.startTime);
  const total = clean(text).length;
  // A line put together from other words than its cues' says nothing about where their pauses fall.
  if (sorted.length === 0 || clean(sorted.map(cueText).join(' ')) !== clean(text)) return [];
  const cuts = [];
  let before = 0;
  sorted.forEach((cue, c) => {
    const previous = sorted[c - 1];
    if (previous) {
      const first = timedWords(cue)[0];
      const last = timedWords(previous).at(-1);
      const resume = first ? first.start : cue.startTime;
      const gap = resume - (last ? last.end : previous.endTime);
      if (gap > 0) cuts.push({ letters: before, seconds: gap, resume, ...(cue.cutEveryPause && { sure: true }) });
    }
    const paused = pausedText(cue);
    if (paused) {
      const pauses = pausesIn(cue);
      const marks = [...paused.matchAll(PAUSE_MARK)];
      const which = pausesOfMarks(marks.map((mark) => Number(mark[1])), pauses);
      marks.forEach((mark, k) => {
        cuts.push({
          letters: before + clean(stripPauses(paused.slice(0, mark.index))).length,
          seconds: Number(mark[1]),
          resume: which[k] === null ? null : pauses[which[k]].resume,
          ...(cue.cutEveryPause && { sure: true }),
        });
      });
    }
    before += clean(cueText(cue)).length;
  });
  const skipped = new Set(Array.isArray(skip) ? skip : []);
  const seen = new Set();
  return cuts.filter((cut) => {
    if (!(cut.seconds >= minPause - 1e-9) || cut.letters <= 0 || cut.letters >= total || skipped.has(cut.letters) || seen.has(cut.letters)) return false;
    seen.add(cut.letters);
    return true;
  });
};

/** The level of `samples` from `from` to `to`, in dBFS (RMS). */
export const levelDb = (samples, from, to) => {
  const a = Math.max(0, Math.floor(from));
  const b = Math.min(samples.length, Math.ceil(to));
  if (b <= a) return -Infinity;
  let sum = 0;
  for (let s = a; s < b; s++) sum += samples[s] * samples[s];
  const rms = Math.sqrt(sum / (b - a));
  return rms > 0 ? 20 * Math.log10(rms) : -Infinity;
};

/**
 * The two aligned `words` a cut after `letters` letters falls between, as
 * `{ k, end, start }`: `k` the index of the one before it, `end` where that
 * one ends and `start` where the next begins, in seconds. Null when it falls
 * between no two.
 */
const wordsAround = (words, letters) => {
  const spoken = (words || []).map((word, k) => ({ word, k })).filter(({ word }) => hasWord(word?.text) && finite(word.start) && finite(word.end));
  let sum = 0;
  for (let s = 0; s < spoken.length - 1; s++) {
    sum += clean(spoken[s].word.text).length;
    if (sum === letters) return { k: spoken[s].k, end: spoken[s].word.end, start: spoken[s + 1].word.start };
    if (sum > letters) break;
  }
  return null;
};

/**
 * Where in the voice the original's pauses belong, for Match source pauses to
 * leave them alone (shortenPauses): for each of `cuts` (sourcePauseCuts), the
 * samples between its two words, `seconds` the original's pause and `resume`
 * where the speaker starts again (null when not known). By the words rather
 * than by how far through the line they fall: a translation's order moves them.
 */
export const pausesKeptAt = (cuts, words, sampleRate) =>
  (cuts || []).flatMap(({ letters, seconds, resume }) => {
    const gap = wordsAround(words, letters);
    if (!gap) return [];
    return [{ from: (Math.min(gap.end, gap.start) - EDGE_SECONDS) * sampleRate, to: (Math.max(gap.end, gap.start) + EDGE_SECONDS) * sampleRate, seconds, resume: resume ?? null }];
  });

/**
 * Where the voice of a line may be cut for a cut at `letters` letters
 * (sourcePauseCuts), sound first. `words` are its aligned words, `kinds`
 * how its script reads after each (wordKinds), `chunks` where it goes quiet
 * (splitChunks) and `speechDb` the level of its speech (levelDb). Returns:
 * - `{ at, how: 'voice' }` where the voice pauses there itself: a chunk
 *   boundary falls between the two words, or it stays QUIET_DROP_DB below its
 *   speech (or below QUIET_FLOOR_DB) for VOICE_PAUSE_SECONDS there, which the
 *   gate misses where a word dies away slowly; the part starts after it;
 * - `{ at, how: 'quiet' }` where it doesn't, but the script has a comma or a
 *   sentence end there and the sound between the two words dips as low for a
 *   moment: `at` is the quietest point;
 * - `{ why }` where it may not be cut: 'words' when the cut doesn't fall
 *   between two timed words, 'runs-on' when the voice runs on there.
 */
export const soundFirstCut = ({ samples, sampleRate, words, kinds, chunks, letters, speechDb }) => {
  const gap = wordsAround(words, letters);
  if (!gap) return { why: 'words' };
  const aEnd = gap.end * sampleRate;
  const bStart = gap.start * sampleRate;
  const edge = EDGE_SECONDS * sampleRate;
  // The voice's own pause: it went quiet between the two words.
  for (let c = 1; c < (chunks || []).length; c++) {
    if (chunks[c - 1].to <= bStart + edge && chunks[c].from >= aEnd - edge) return { at: chunks[c].from, how: 'voice' };
  }
  // How quiet it gets between the two words, measured over QUIET_WINDOW_SECONDS.
  const quiet = Math.max(QUIET_FLOOR_DB, (finite(speechDb) ? speechDb : 0) - QUIET_DROP_DB);
  const win = Math.max(1, Math.round(QUIET_WINDOW_SECONDS * sampleRate));
  const mid = (aEnd + bStart) / 2;
  const lo = Math.min(aEnd, bStart, mid - win / 2);
  const hi = Math.max(aEnd, bStart, mid + win / 2);
  const step = Math.max(1, Math.round(win / 4));
  let best = null;
  let run = null;
  let longest = null;
  for (let s = lo; s <= Math.max(lo, hi - win); s += step) {
    const db = levelDb(samples, s, s + win);
    if (!best || db < best.db) best = { db, at: Math.round(s + win / 2) };
    run = db <= quiet ? { from: run?.from ?? s, to: s + win } : null;
    if (run && (!longest || run.to - run.from > longest.to - longest.from)) longest = run;
  }
  if (longest && longest.to - longest.from >= VOICE_PAUSE_SECONDS * sampleRate) return { at: Math.round(longest.to - PART_LEAD_SECONDS * sampleRate), how: 'voice' };
  if ((kinds?.[gap.k] ?? 'word') === 'word') return { why: 'runs-on' };
  return best && best.db <= quiet ? { at: best.at, how: 'quiet' } : { why: 'runs-on' };
};

/** Where in `pauses` (linePauses, `[[start, end]]`) the speaker starts again nearest `t`, within `reach` seconds; null when none is. */
export const nearestResume = (pauses, t, reach = 1) => {
  let best = null;
  for (const [, end] of pauses || []) if (Math.abs(end - t) <= reach && (best === null || Math.abs(end - t) < Math.abs(best - t))) best = end;
  return best;
};

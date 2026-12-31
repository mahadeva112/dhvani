import { apiJson } from './apiClient.ts';
import type { AudioSegment } from '../types';
import { pausesOfMarks } from '../server/lib/sourceCuts.js';

/**
 * Mark pauses (server/providers/gemini/pauseMarks.js): the original's pauses
 * put into dub lines that have no marks for them, words unchanged, so Sync
 * cuts the dub there and each piece sits under its piece of the original.
 */

/** A silence inside a cue at least this long is a pause (server/lib/translationPauses.js). */
const PAUSE_SECONDS = 0.3;
const PAUSE_TAG = /\[pause\s+(\d+(?:\.\d+)?)\s*s\]/gi;
const hasWord = (text: unknown) => /[\p{L}\p{N}]/u.test(String(text ?? ''));
const withoutPauseTags = (text: string) =>
  text.replace(PAUSE_TAG, ' ').replace(/\s+([,.!?;:…])/g, '$1').replace(/\s{2,}/g, ' ').trim();

const dubText = (seg: AudioSegment) => String(seg.textTarget || seg.targetText || '').trim();
const sourceText = (seg: AudioSegment) => String(seg.textSource ?? seg.originalText ?? seg.text ?? '').trim();

/** The cue's timed words when they match its original one for one, else null (as the server reads them). */
const timedWords = (seg: AudioSegment) => {
  const words = (seg.words || []).filter((w) => hasWord(w?.text) && Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= w.start);
  const tokens = sourceText(seg).split(/\s+/).filter(hasWord);
  return words.length >= 2 && words.length === tokens.length ? words : null;
};

/**
 * A cue whose original pauses inside it, with a dub line that has no marks for
 * those pauses. A line with some marks was marked already: translation marks
 * every pause, and Mark pauses leaves out only those the word order has no
 * place for, so asking again would find none.
 */
export const needsPauseMarks = (seg: AudioSegment): boolean => {
  const line = dubText(seg);
  const words = line ? timedWords(seg) : null;
  if (!words) return false;
  let pauses = 0;
  for (let w = 1; w < words.length; w++) if (words[w].start - words[w - 1].end >= PAUSE_SECONDS) pauses += 1;
  if (!pauses) return false;
  const paused = String(seg.pausedTarget || '').trim();
  return !(paused && withoutPauseTags(paused) === line && [...paused.matchAll(PAUSE_TAG)].length > 0);
};

/** What the translation said of a cue it left the pauses out of (Flow), while its line still says that; null otherwise. */
export const pausesLeftOutOf = (seg: AudioSegment) =>
  seg.pausesLeftOut && seg.pausesLeftOut.text === dubText(seg) && needsPauseMarks(seg) ? seg.pausesLeftOut : null;

/** A cue's line, and the same line with its marks. */
export type PauseMark = { id: string; line: string; pausedTarget: string };
type PauseCue = { id: string; text: string; line: string; words: NonNullable<AudioSegment['words']> };

/**
 * Answers already had, by cue, original, line and language: the marked line,
 * or null when the line took none. Asked for while the script is worked on
 * (linesToPause), the marks go into the lines on Review, and Dub & sync
 * starts voicing at once. Held for this run of the app only.
 */
const answered = new Map<string, string | null>();
/** Questions still on their way, so a Sync pressed meanwhile waits for them instead of asking again. */
const asking = new Map<string, Promise<string | null>>();
const MAX_ANSWERS = 5000;

/* Review shows which lines are being asked about and which took no marks: told when either changes. */
let answersVersion = 0;
const watchers = new Set<() => void>();
const answersChanged = () => {
  answersVersion += 1;
  watchers.forEach((watch) => watch());
};
export const watchPauseAnswers = (watch: () => void) => {
  watchers.add(watch);
  return () => void watchers.delete(watch);
};
export const pauseAnswersVersion = () => answersVersion;

const answerKey = (cue: PauseCue, language: string) =>
  JSON.stringify([language, cue.id, cue.text, cue.line, cue.words.map((w) => [w.start, w.end])]);

const pauseCueOf = (seg: AudioSegment): PauseCue => ({ id: String(seg.id), text: sourceText(seg), line: dubText(seg), words: seg.words || [] });

/**
 * What is known of a line whose pauses have no marks: being asked about, asked
 * and found to have no place for them, or left out by its translation (no
 * place there either, or the speaker was only `searching` for a word); null for
 * any other line.
 */
export const pauseAskOf = (seg: AudioSegment, language: string): 'asking' | 'no-place' | 'searching' | null => {
  if (!needsPauseMarks(seg)) return null;
  const key = answerKey(pauseCueOf(seg), language);
  if (asking.has(key)) return 'asking';
  if (answered.get(key) === null) return 'no-place';
  const left = pausesLeftOutOf(seg);
  return left ? (left.searching ? 'searching' : 'no-place') : null;
};

/** Waits for `promise`, or stops at once when `signal` is aborted. */
const unlessAborted = <T,>(promise: Promise<T>, signal?: AbortSignal): Promise<T> => {
  if (!signal) return promise;
  signal.throwIfAborted();
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', stop, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
};

/** Asks the server for these cues, all in one request, keeping each answer. */
const askServer = (cues: PauseCue[], language: string): Map<string, Promise<string | null>> => {
  const keys = cues.map((cue) => answerKey(cue, language));
  const request = apiJson<{ marked?: { id: string; pausedTarget: string }[]; missed?: string[]; failed?: string[] }>('/translation/pause-marks', {
    body: { cues, targetLanguage: language },
  }).then((result) => {
    const byId = new Map((Array.isArray(result.marked) ? result.marked : []).map((m) => [String(m.id), String(m.pausedTarget ?? '')]));
    const failed = new Set((Array.isArray(result.failed) ? result.failed : []).map(String));
    if (answered.size > MAX_ANSWERS) answered.clear();
    return cues.map((cue, i) => {
      const paused = byId.get(cue.id);
      // The same words, letter for letter: the marks never change the script.
      const answer = paused !== undefined && withoutPauseTags(paused) === cue.line ? paused : null;
      // A line whose call failed was not answered: it can be asked about again, and nothing says it has no place.
      if (!failed.has(cue.id)) answered.set(keys[i], answer);
      return answer;
    });
  });
  request.catch(() => {}).finally(() => {
    keys.forEach((key) => asking.delete(key));
    answersChanged();
  });
  const out = new Map<string, Promise<string | null>>();
  keys.forEach((key, i) => {
    const one = request.then((answers) => answers[i]);
    asking.set(key, one);
    out.set(key, one);
  });
  answersChanged();
  return out;
};

/**
 * Asks the server where the marks go in these cues' lines. `marked` holds
 * each cue that took them, with the line it was sent, so a line edited while
 * waiting keeps the edit (withPauseMarks). A line asked about before, or
 * being asked about now, is not asked again.
 */
export const requestPauseMarks = async (
  cues: AudioSegment[],
  language: string,
  { signal, retryMissed = false }: { signal?: AbortSignal; retryMissed?: boolean } = {}
): Promise<{ marked: PauseMark[]; missed: string[] }> => {
  const sent: PauseCue[] = cues
    // Left out by the translation: only asked about when the user asks (retryMissed).
    .filter((seg) => needsPauseMarks(seg) && (retryMissed || !pausesLeftOutOf(seg)))
    .map(pauseCueOf);
  if (!sent.length) return { marked: [], missed: [] };
  const keys = sent.map((cue) => answerKey(cue, language));
  // Asked by hand (Mark pauses), a line that took no marks before is asked again.
  if (retryMissed) keys.forEach((key) => answered.get(key) === null && answered.delete(key));
  const fresh = sent.filter((_, i) => !answered.has(keys[i]) && !asking.has(keys[i]));
  const asked = fresh.length ? askServer(fresh, language) : new Map<string, Promise<string | null>>();
  const answers = await unlessAborted(
    Promise.all(keys.map((key) => (answered.has(key) ? answered.get(key) ?? null : (asked.get(key) ?? asking.get(key) ?? Promise.resolve(null))))),
    signal
  );
  const marked = sent
    .map((cue, i) => ({ id: cue.id, line: cue.line, pausedTarget: answers[i] ?? '' }))
    .filter((m) => m.pausedTarget);
  const got = new Set(marked.map((m) => m.id));
  return { marked, missed: sent.map((c) => c.id).filter((id) => !got.has(id)) };
};

/**
 * Marks ahead: the marks of every line that needs them, asked for while the
 * script is worked on, so they are seen and corrected on Review and the voice
 * is given them. None when it failed: Sync asks again.
 */
export const markPausesAhead = (segments: AudioSegment[], language: string): Promise<PauseMark[]> =>
  requestPauseMarks(segments.filter((seg) => Boolean(dubText(seg))), language).then(
    ({ marked }) => marked,
    () => []
  );

/** Lines still to be asked about: none means Dub & sync needs no wait for marks. */
export const pausesLeftToMark = (segments: AudioSegment[], language: string): number =>
  segments.filter((seg) => {
    if (!dubText(seg) || !needsPauseMarks(seg) || pausesLeftOutOf(seg)) return false;
    const key = answerKey(pauseCueOf(seg), language);
    return !answered.has(key) && !asking.has(key);
  }).length;

/**
 * The cues whose marks may be put in by themselves: those not in a line the
 * last Sync voiced. New marks there would leave the line waiting for another
 * Sync, and voice it again, for a change nobody made; Mark pauses still does
 * it when asked.
 */
export const unvoicedCues = (segments: AudioSegment[], report: { units: { cueIds: (string | number)[]; silent?: boolean }[] } | null | undefined): AudioSegment[] => {
  const voiced = new Set((report?.units ?? []).filter((unit) => !unit.silent).flatMap((unit) => unit.cueIds.map(String)));
  return voiced.size ? segments.filter((seg) => !voiced.has(String(seg.id))) : segments;
};

/** Whether any line waits for marks: not asked about yet, or its answer (known already, after an Undo) not in it. */
export const linesToPause = (segments: AudioSegment[], language: string): boolean =>
  segments.some((seg) => Boolean(dubText(seg)) && needsPauseMarks(seg) && pauseAskOf(seg, language) === null);

/** `segments` with the marks on each cue that still says the line it was marked on; null when none still does. */
export const withPauseMarks = (segments: AudioSegment[], marked: PauseMark[]): AudioSegment[] | null => {
  const byId = new Map(marked.map((m) => [m.id, m]));
  let changed = false;
  const next = segments.map((seg) => {
    const m = byId.get(String(seg.id));
    if (!m || dubText(seg) !== m.line || seg.pausedTarget === m.pausedTarget) return seg;
    changed = true;
    return { ...seg, pausedTarget: m.pausedTarget };
  });
  return changed ? next : null;
};

const PUNCT_END = /[,.;:!?।॥–—…]$/u;
/** How long a word reads, roughly: its letters with their vowel signs (matras count as sound). */
const letterCount = (text: string) => text.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]/gu, '').length;

/**
 * For the pauses a line's word order has no place for: a mark
 * put where the line is as far through as the speaker is through their
 * speech at the pause, between the marks it already has, at the nearest
 * comma or full stop within a quarter of that stretch, else between the
 * nearest two words. Returns the line with every mark (`pausedTarget`) and
 * which marks are estimates (`guessed`, their indexes in order); null when
 * nothing is missing, the marks it has can't be told apart, or no place is
 * left. The words never change.
 */
export const guessMissingMarks = (seg: AudioSegment): { pausedTarget: string; guessed: number[] } | null => {
  const line = dubText(seg);
  const words = line ? timedWords(seg) : null;
  if (!words) return null;
  // The original's pauses: after which word, how long, and the speech said before it.
  const pauses: { after: number; seconds: number; resume: number; said: number }[] = [];
  let silent = 0;
  for (let w = 1; w < words.length; w++) {
    const gap = words[w].start - words[w - 1].end;
    if (gap >= PAUSE_SECONDS) {
      pauses.push({ after: w - 1, seconds: gap, resume: words[w].start, said: words[w - 1].end - words[0].start - silent });
      silent += gap;
    }
  }
  if (!pauses.length) return null;
  const total = words[words.length - 1].end - words[0].start - silent;

  const paused = String(seg.pausedTarget || '').trim();
  const valid = paused && withoutPauseTags(paused) === line ? paused : '';
  // The dub's words, and after which of them each mark it has stands.
  const tokens = (valid || line).split(/\s+/).filter(Boolean);
  const dub: string[] = [];
  const kept: { after: number; tag: string; seconds: number }[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tag = tokens.slice(i, i + 2).join(' ').match(/^\[pause\s+(\d+(?:\.\d+)?)\s*s\]$/i);
    if (tag) {
      if (dub.length) kept.push({ after: dub.length - 1, tag: tag[0], seconds: Number(tag[1]) });
      i += 1;
      continue;
    }
    dub.push(tokens[i]);
  }
  if (dub.length < 2 || kept.length >= pauses.length) return null;
  const which = pausesOfMarks(kept.map((k) => k.seconds), pauses);
  if (which.some((p) => p === null)) return null;

  let sum = 0;
  const through = dub.map((w) => (sum += letterCount(w)));
  const letters = through[through.length - 1];
  // Where the line and the speech are known to meet: its ends and each mark it has.
  const anchors = [
    { said: 0, letters: 0, after: -1 },
    ...kept.map((k, n) => ({ said: pauses[which[n] as number].said, letters: through[k.after], after: k.after })),
    { said: total, letters, after: dub.length - 1 },
  ];
  const taken = new Set(kept.map((k) => k.after));
  const placed = new Map<number, number>(kept.map((k, n) => [which[n] as number, k.after]));
  pauses.forEach((pause, p) => {
    if (placed.has(p)) return;
    anchors.sort((a, b) => a.said - b.said);
    const before = [...anchors].reverse().find((a) => a.said <= pause.said);
    const after = anchors.find((a) => a.said > pause.said);
    if (!before || !after || after.letters - before.letters < 2) return;
    const span = after.letters - before.letters;
    const want = before.letters + ((pause.said - before.said) / Math.max(1e-6, after.said - before.said)) * span;
    const options: number[] = [];
    for (let j = before.after + 1; j < after.after; j++) if (!taken.has(j)) options.push(j);
    if (!options.length) return;
    const near = (list: number[]) => list.reduce((best, j) => (Math.abs(through[j] - want) < Math.abs(through[best] - want) ? j : best), list[0]);
    const marked = options.filter((j) => PUNCT_END.test(dub[j]) && Math.abs(through[j] - want) <= span / 4);
    const j = marked.length ? near(marked) : near(options);
    taken.add(j);
    placed.set(p, j);
    anchors.push({ said: pause.said, letters: through[j], after: j });
  });
  if (placed.size === kept.length) return null;

  // The line again, a mark after each placed word, in order.
  const order = [...placed.entries()].sort((a, b) => a[1] - b[1]);
  const tagAt = new Map(order.map(([p, j]) => [j, { p, tag: kept.find((k) => k.after === j)?.tag }]));
  const guessed: number[] = [];
  let n = 0;
  const out: string[] = [];
  dub.forEach((word, j) => {
    out.push(word);
    const at = tagAt.get(j);
    if (!at || j === dub.length - 1) return;
    if (!at.tag) guessed.push(n);
    out.push(at.tag ?? `[pause ${Math.min(2, Math.max(0.1, Math.round(pauses[at.p].seconds * 10) / 10)).toFixed(1)}s]`);
    n += 1;
  });
  const pausedTarget = out.join(' ');
  if (withoutPauseTags(pausedTarget) !== line || !guessed.length) return null;
  return { pausedTarget, guessed };
};

/**
 * The cue as it was before Sync cut it at every pause (1.5.96 to 1.5.108): no
 * cutEveryPause, and no marks Sync placed there by estimate. The marks the
 * translation or Mark pauses gave stay.
 */
export const withoutForcedCuts = (seg: AudioSegment): AudioSegment => {
  if (!seg.cutEveryPause && !seg.pauseGuess) return seg;
  const { cutEveryPause: _cut, pauseGuess: guess, ...rest } = seg;
  const paused = String(seg.pausedTarget || '').trim();
  if (!guess || paused !== guess.paused) return rest;
  const drop = new Set(guess.marks);
  let n = -1;
  const kept = paused.replace(/\s*\[pause\s+\d+(?:\.\d+)?\s*s\]/gi, (mark) => (drop.has(++n) ? '' : mark)).trim();
  return { ...rest, pausedTarget: /\[pause\s+\d/i.test(kept) ? kept : undefined };
};

/**
 * Prepare the cues for Sync's cuts at the original's pauses: the marks the
 * model gives. Sync cuts there only where the voice pauses, or after a comma
 * or full stop where the sound dips (sound first); elsewhere the line runs on.
 */
export const prepareSyncPauseCuts = async (
  segments: AudioSegment[],
  language: string,
  { signal, lockedCueIds }: { signal?: AbortSignal; lockedCueIds: ReadonlySet<string> }
): Promise<AudioSegment[]> => {
  const eligible = (seg: AudioSegment) => !lockedCueIds.has(String(seg.id)) && Boolean(dubText(seg));
  // A locked take keeps the text it was voiced from; only its forced cuts go.
  const cleared = segments.map((seg) => {
    if (eligible(seg)) return withoutForcedCuts(seg);
    if (!seg.cutEveryPause) return seg;
    const { cutEveryPause: _cut, ...rest } = seg;
    return rest;
  });
  const { marked } = await requestPauseMarks(cleared.filter(eligible), language, { signal }).catch((err) => {
    if (signal?.aborted) throw err;
    // Sync still cuts between cues where the speaker paused if the marking service is unavailable.
    console.warn('Pause marking failed. Sync cuts only between cues.', err);
    return { marked: [] };
  });
  signal?.throwIfAborted();
  return withPauseMarks(cleared, marked) ?? cleared;
};

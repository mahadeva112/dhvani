import type { AudioSegment } from '../types';
import { captionWordTimes, clampTrim, keptLength, MIN_TRIM_SECONDS, type VideoSpan, type VideoTrim } from './videoEdit.ts';
import { retimeWords } from './transcriptEdit.ts';
import { timelineAt, type V1Runs } from './v1Runs.ts';

/*
 * Video edit's Script panel (2026-12-23, docs/video-edit-next-mocks.html, Mock A), the sums: words picked
 * in the script become stretches of V1 left out, in the same `trim.removed` the Blade and Delete use. So
 * playback, the MP4, DaVinci and Undo need nothing of their own, and nothing on the timeline moves.
 */

/** Whose words are shown and cut by: the original speaker's, or the dub's. */
export type ScriptVoice = 'original' | 'dub';

/** A word where it is heard on the timeline, in seconds. */
export interface ScriptWord {
  text: string;
  start: number;
  end: number;
}

/** One line of the script, with the words of both voices. */
export interface ScriptLine {
  id: string;
  /** The speaker, when there are several. */
  who: string;
  start: number;
  end: number;
  original: ScriptWord[];
  /** Only the words the dub still says: one trimmed or cut away in Audio edit is left out. */
  dub: ScriptWord[];
  /** Voices whose words here have no measured times: they are shared out over the line by length. */
  guessed: { original: boolean; dub: boolean };
  /** The original is written without spaces (Chinese, Japanese, Thai…), a word at a time as it was heard. */
  tight?: boolean;
}

/** A word with its place in the script: its line, and its number in that line. */
export interface PlacedWord extends ScriptWord {
  line: number;
  word: number;
}

/** A word as compared: lower case, punctuation gone. */
const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}'’]/gu, '');
const tokensOf = (text: string) => text.split(/\s+/).filter(Boolean);
const sourceText = (seg: AudioSegment) => String(seg.textSource || seg.originalText || '').trim();
const dubText = (seg: AudioSegment) => String(seg.textTarget || seg.targetText || '').trim();
const spread = (text: string, start: number, end: number): ScriptWord[] => {
  const times = captionWordTimes({ start, end, text }, []);
  return tokensOf(text).map((t, i) => ({ text: t, start: times[i]?.start ?? start, end: times[i]?.end ?? end }));
};

const originalWords = (seg: AudioSegment): { words: ScriptWord[]; guessed: boolean; tight: boolean } => {
  const text = sourceText(seg);
  const tokens = tokensOf(text);
  const heard = (seg.words ?? []).filter((w) => w?.text?.trim() && Number.isFinite(w.start) && Number.isFinite(w.end));
  if (heard.length === 0) return { words: spread(text, seg.startTime, seg.endTime), guessed: tokens.length > 0, tight: false };
  // As heard, or all in other letters (a script typed in another writing), a word for a word.
  const was = new Set(heard.map((w) => plain(w.text)));
  if (heard.length === tokens.length && (tokens.every((t, i) => plain(t) === plain(heard[i].text)) || !tokens.some((t) => was.has(plain(t))))) return { words: heard.map((w, i) => ({ text: tokens[i], start: w.start, end: w.end })), guessed: false, tight: false };
  // No spaces in the writing: the words are the ones heard.
  if (tokens.length > 0 && heard.length >= tokens.length * 3) return { words: heard.map((w) => ({ text: w.text.trim(), start: w.start, end: w.end })), guessed: false, tight: true };
  // Edited by hand since: the words still there keep their times.
  const words = retimeWords(heard, text, seg.startTime, seg.endTime);
  return { words: words.map((w) => ({ text: w.text, start: w.start, end: w.end })), guessed: false, tight: false };
};

/**
 * The script for the panel, in the original's order. `dubWords` are the dub's measured words by cue id
 * (services/voiceWords.ts, null where nothing says a word any more); `synced` the cues where Sync placed
 * them, for a line whose words are not measured yet. Neither given: the project has no dub.
 */
export const scriptLinesOf = (
  segments: AudioSegment[],
  { dubWords, synced, speakers = false, runs = null }: { dubWords?: Map<string, (ScriptWord | null)[]> | null; synced?: AudioSegment[] | null; speakers?: boolean; /** V1's pieces where the user put them: the original's words are heard where theirs is. */ runs?: V1Runs | null } = {}
): ScriptLine[] => {
  const placed = new Map((synced ?? []).map((seg) => [String(seg.id), seg]));
  /** Words of the original where V1 plays them; those of a piece taken off are not heard. */
  const heard = (words: ScriptWord[]) =>
    runs
      ? words.flatMap((w) => {
          const start = timelineAt(runs, w.start);
          return start === null ? [] : [{ ...w, start, end: start + w.end - w.start }];
        })
      : words;
  return [...segments]
    .sort((a, b) => a.startTime - b.startTime)
    .map((seg) => {
      const id = String(seg.id);
      const said = originalWords(seg);
      const { guessed, tight } = said;
      const words = heard(said.words);
      const from = runs ? words[0]?.start ?? placed.get(id)?.startTime ?? seg.startTime : seg.startTime;
      const measured = dubWords?.get(id);
      const at = placed.get(id);
      const text = dubText(seg);
      const dub = measured
        ? tokensOf(text).flatMap((t, i) => {
            const w = measured[i];
            return w ? [{ text: t, start: w.start, end: w.end }] : [];
          })
        : at
          ? spread(text, at.startTime, at.endTime)
          : [];
      return {
        id,
        who: speakers ? (seg.speaker || '').trim() : '',
        start: from,
        end: from + seg.endTime - seg.startTime,
        original: words,
        dub,
        guessed: { original: guessed, dub: !measured && dub.length > 0 },
        ...(tight && { tight }),
      };
    })
    .filter((line) => line.original.length > 0 || line.dub.length > 0)
    .sort((a, b) => (runs ? a.start - b.start : 0));
};

/** Every word of one voice in time order, each with its place in the script. */
export const wordsInOrder = (lines: ScriptLine[], voice: ScriptVoice): PlacedWord[] =>
  lines
    .flatMap((l, line) => l[voice].map((w, word) => ({ ...w, line, word })))
    .filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= w.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);

/* ------------------------------------------------------------------ */
/* Where a cut falls                                                   */
/* ------------------------------------------------------------------ */

/** A cut takes this much of the quiet beside a word, so its breath and tail go with it. */
const PAD = 0.04;
/** Quiet shorter than this left between two cuts is no pause any more, only a flash of picture: it goes with them. */
const SLIVER = 0.2;

/**
 * `at` on a frame, as near as can be. `side` says which edge of the cut it is: the first may not pass back over
 * `wall` (the end of the word before), the last not forward over it (the start of the word after). Where no frame
 * lies between the wall and `word`, the frame nearest the word is taken.
 */
const onFrame = (at: number, side: 'start' | 'end', wall: number, word: number, fps: number) => {
  if (!(fps > 0)) return at;
  const way = side === 'start' ? 1 : -1;
  const frame = Math.round(at * fps) / fps;
  if ((frame - wall) * way >= -1e-6) return frame;
  const next = frame + way / fps;
  return (word - next) * way >= -1e-6 ? next : Math.round(word * fps) / fps;
};

/**
 * The stretches of V1 that hold the picked words, on frames: words said one after another are one stretch,
 * with the pauses between them. An edge stops halfway to the next word that stays.
 */
export const spansOfWords = (picked: (w: PlacedWord) => boolean, words: PlacedWord[], fps = 0): VideoSpan[] => {
  const out: VideoSpan[] = [];
  let run: { start: number; end: number; wall: number } | null = null;
  let heard = 0;
  const close = (next: number) => {
    if (!run) return;
    const from = onFrame(run.start - Math.min(PAD, Math.max(0, run.start - run.wall) / 2), 'start', run.wall, run.start, fps);
    const to = onFrame(run.end + Math.min(PAD, Math.max(0, next - run.end) / 2), 'end', next, run.end, fps);
    if (to > from) out.push({ start: Math.max(0, from), end: to });
    run = null;
  };
  for (const w of words) {
    if (picked(w)) {
      if (run) run.end = Math.max(run.end, w.end);
      else run = { start: w.start, end: w.end, wall: heard };
    } else {
      close(w.start);
      heard = Math.max(heard, w.end);
    }
  }
  close(Infinity);
  return out;
};

/** `spans` in order, joined where they touch. */
const joined = (spans: VideoSpan[]) => {
  const out: VideoSpan[] = [];
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1];
    if (last && s.start <= last.end + 1e-6) last.end = Math.max(last.end, s.end);
    else out.push({ ...s });
  }
  return out;
};
const less = (from: VideoSpan[], take: VideoSpan[]) =>
  take.reduce(
    (left, t) => left.flatMap((r) => (r.end <= t.start || r.start >= t.end ? [r] : [{ start: r.start, end: t.start }, { start: t.end, end: r.end }].filter((x) => x.end - x.start > 1e-6))),
    from
  );
/** Whether a word is said inside `from`–`to`: told by its middle. */
const saidIn = (words: ScriptWord[], from: number, to: number) => words.some((w) => (w.start + w.end) / 2 > from && (w.start + w.end) / 2 < to);
const near = (list: number[], t: number, within: number) => list.some((x) => Math.abs(x - t) < within);

/**
 * `spans` left out of V1. Their edges become cut points, so each stays a piece Delete puts back on the
 * timeline; quiet too short to see between two cuts goes with them. Null when less than a second is left.
 */
export const cutSpans = (trim: VideoTrim, spans: VideoSpan[], length: number, words: ScriptWord[] = []): VideoTrim | null => {
  const old = trim.removed ?? [];
  const removed: VideoSpan[] = [];
  for (const s of joined([...old, ...spans])) {
    const last = removed[removed.length - 1];
    const mine = (r: VideoSpan) => spans.some((x) => x.start < r.end && x.end > r.start);
    if (last && s.start - last.end < SLIVER && (mine(last) || mine(s)) && !saidIn(words, last.end, s.start)) last.end = Math.max(last.end, s.end);
    else removed.push({ ...s });
  }
  const splits = [...(trim.splits ?? [])];
  for (const r of removed) for (const t of [r.start, r.end]) if (!near(splits, t, 0.02)) splits.push(t);
  const next = clampTrim({ ...trim, splits, removed }, length);
  return keptLength(next) >= Math.min(MIN_TRIM_SECONDS, length) - 1e-6 ? next : null;
};

/**
 * `spans` kept again, also where In or Out had cut them off (only they come back, not all up to there).
 * A cut point with both sides kept again goes; the Blade's own elsewhere stay.
 */
export const putBackSpans = (trim: VideoTrim, spans: VideoSpan[], length: number, words: ScriptWord[] = []): VideoTrim => {
  let { start, end } = trim;
  let removed = [...(trim.removed ?? [])];
  for (const s of joined(spans)) {
    if (s.start < start) {
      if (s.end < start) removed.push({ start: s.end, end: start });
      start = s.start;
    }
    if (s.end > end) {
      if (s.start > end) removed.push({ start: end, end: s.start });
      end = s.end;
    }
  }
  const was = joined(removed);
  // What is left of a cut beside the words put back, too short to be one and with no word in it, comes back too.
  removed = less(was, joined(spans)).filter(
    (r) => r.end - r.start >= SLIVER || was.some((w) => Math.abs(w.start - r.start) < 1e-6 && Math.abs(w.end - r.end) < 1e-6) || saidIn(words, r.start, r.end)
  );
  const edges = removed.flatMap((r) => [r.start, r.end]);
  const gone = was.flatMap((r) => [r.start, r.end]);
  const splits = (trim.splits ?? []).filter((t) => near(edges, t, 0.03) || !near(gone, t, 0.03));
  for (const t of edges) if (!near(splits, t, 0.02)) splits.push(t);
  return clampTrim({ start, end, splits, removed }, length);
};

/** Everything cut out in between, back: In and Out stay, and so do the Blade's cuts with both sides kept. */
export const putAllBack = (trim: VideoTrim, length: number): VideoTrim => putBackSpans(trim, trim.removed ?? [], length);

/** Seconds left out in between. */
export const removedSeconds = (trim: VideoTrim) => (trim.removed ?? []).reduce((sum, r) => sum + r.end - r.start, 0);

/** Tells whether the middle of a stretch is left out of the MP4, by a cut or by In and Out. */
export const cutTest = (trim: VideoTrim) => {
  const removed = trim.removed ?? [];
  return (start: number, end: number) => {
    const mid = (start + end) / 2;
    if (mid < trim.start || mid > trim.end) return true;
    let lo = 0;
    let hi = removed.length - 1;
    while (lo <= hi) {
      const n = (lo + hi) >> 1;
      if (mid < removed[n].start) hi = n - 1;
      else if (mid >= removed[n].end) lo = n + 1;
      else return true;
    }
    return false;
  };
};

/* ------------------------------------------------------------------ */
/* Pauses                                                              */
/* ------------------------------------------------------------------ */

export interface ScriptPause extends VideoSpan {
  /** Before the first word or after the last: shown, and never cut with the others (an opening or an end card may be there). */
  edge?: 'start' | 'end';
}

/**
 * The stretches at least `min` seconds long where nobody speaks. Give the words of every voice that must
 * not be cut: with a dub, a pause of the original where the dub talks is no pause.
 */
export const pausesOf = (words: ScriptWord[], min: number, length: number): ScriptPause[] => {
  const sorted = [...words].sort((a, b) => a.start - b.start);
  if (sorted.length === 0) return [];
  const out: ScriptPause[] = [];
  let at = 0;
  sorted.forEach((w, n) => {
    if (w.start - at >= min - 1e-6) out.push({ start: at, end: w.start, ...(n === 0 && { edge: 'start' as const }) });
    at = Math.max(at, w.end);
  });
  if (length - at >= min - 1e-6) out.push({ start: at, end: length, edge: 'end' });
  return out;
};

/** What is cut of a pause: all but `keep` seconds beside each word, on frames. Null when nothing worth cutting is left. */
export const pauseSpan = (pause: ScriptPause, keep: number, fps = 0): VideoSpan | null => {
  const snap = (t: number, up: boolean) => (fps > 0 ? (up ? Math.ceil(t * fps - 1e-6) : Math.floor(t * fps + 1e-6)) / fps : t);
  const start = pause.edge === 'start' ? 0 : snap(pause.start + keep, true);
  const end = pause.edge === 'end' ? pause.end : snap(pause.end - keep, false);
  return end - start >= 0.08 ? { start, end } : null;
};

/* ------------------------------------------------------------------ */
/* Filler words                                                        */
/* ------------------------------------------------------------------ */

/** Sounds, not words, in any language written with these letters ("um" and "er" are words in Portuguese and German). */
const SOUNDS_ANY = ['umm', 'ummm', 'uhm', 'uhh', 'uhhh', 'erm', 'errm', 'hmm', 'hmmm', 'mmm', 'ahh', 'ehh', 'उम', 'उम्म', 'अम्म', 'हम्म', 'उह', 'উম', 'উম্ম', 'উহ', 'ம்ம்', 'உம்ம்', 'ఉమ్', 'ഉം', 'ಉಮ್', 'ઉમ', 'ਉਮ'];
const SOUNDS_ENGLISH = ['um', 'uh', 'er', 'ah', 'eh', 'mm', 'hm'];
/** Words that are filler only where commas set them apart. */
const ASIDES_ENGLISH = [['you', 'know'], ['i', 'mean'], ['like']];

const PAUSED = /[,،،;:.?!…।—–-]["'”’)]*$/u;

export interface FillerPlace {
  line: number;
  /** Its first and last word in the line. */
  from: number;
  to: number;
}
export interface FillerKind {
  text: string;
  places: FillerPlace[];
}

/** The filler in the original's words, each kind with every place it is said, the commonest first. */
export const fillersIn = (lines: ScriptLine[], language = ''): FillerKind[] => {
  const english = /^en\b|english/i.test(language.trim());
  const sounds = new Set(english ? [...SOUNDS_ANY, ...SOUNDS_ENGLISH] : SOUNDS_ANY);
  const found = new Map<string, FillerPlace[]>();
  const add = (text: string, place: FillerPlace) => found.set(text, [...(found.get(text) ?? []), place]);
  lines.forEach((l, line) => {
    const words = l.original.map((w) => plain(w.text));
    for (let n = 0; n < words.length; n++) {
      if (sounds.has(words[n])) {
        add(words[n], { line, from: n, to: n });
        continue;
      }
      if (!english) continue;
      const aside = ASIDES_ENGLISH.find((a) => a.every((w, i) => words[n + i] === w));
      if (!aside) continue;
      const last = n + aside.length - 1;
      const apart = (n === 0 || PAUSED.test(l.original[n - 1].text)) && /[,…—–-]["'”’)]*$/u.test(l.original[last].text);
      // "Like, …" at the start of a line may be "Like" with a comma after a name; only between two commas is it filler.
      if (!apart || (aside.length === 1 && n === 0)) continue;
      add(aside.join(' '), { line, from: n, to: last });
      n = last;
    }
  });
  return [...found].map(([text, places]) => ({ text, places })).sort((a, b) => b.places.length - a.places.length || a.text.localeCompare(b.text));
};

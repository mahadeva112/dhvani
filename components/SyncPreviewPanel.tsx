import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronsLeftRight, ChevronsRightLeft, Equal, Loader2, MoreHorizontal, Pencil, RotateCcw, Scissors, X, type LucideIcon } from 'lucide-react';
import { blendOf, hueOf, withAlpha } from './lineColors';
import { FIT_TEXT_MIN_WIDTH_PX, FitText } from './FitText';
import { LANE_ROWS, WORDS_PX_PER_SECOND, cueNumbersOf, cueRange, useLaneWidth } from './review/LineColumns';
import { PauseCard } from './review/PauseCard';
import { SCISSORS_PX, gapsInText, nearestGap, type TextGap } from './review/cutPoint';
import { AudioSegment } from '../types';
import {
  LineSuggestion,
  MIN_TRIM_SECONDS,
  previewSync,
  SyncJoinSettings,
  SyncPrecision,
  SyncPreview,
  SyncPreviewUnit,
  TRIM_TOLERANCE,
  isShortSpeech,
  wantsChange,
} from '../services/syncService';
import type { EstimateMethod } from '../services/syncService';
import type { RateBasis } from '../services/voiceRate';
import { timeLine } from '../services/speechTiming';
import { reportError } from '../services/errorPopup';
import { PhoneticTextarea } from './review/PhoneticTextarea';
import { LINE_GAP_SECONDS, MAX_LINE_RATE, MIN_LINE_RATE, PART_GAP_SECONDS, PAUSE_MARK, estimatedWords, lanePartsOf, letterCount, partEnd, partPiecesOf, partRoomEnd, pauseStopsOf, rateZone, roomEnd, sourceChunksOf, type LinePart, type PauseChoice, type PauseStop } from '../services/linePlaces';

/**
 * Sync preview: before anything is voiced, which lines are likely to fit the
 * time the original gives them, drawn on the same Original / Dub timeline the
 * sync report uses, and the controls Review rewords lines with: a shorter
 * wording for a line likely too long, a fuller one for a line likely to end
 * while the original speaker is still talking. Lengths are estimated from characters and a
 * speaking rate, so every figure here says so. See server/lib/syncPreview.js.
 */

/** The length the user trimmed a line to. */
const TRIM_BOX = 'border-2 border-dashed border-indigo-300/90';
/** The line picked, while another is heard (the one heard stands in a white light, LineColumns). */
const SELECTED_RING = '0 0 0 1.5px #f6f6f7';
/** Past a line's room, over its clip: red when it runs long, a faint amber while it is only tight. */
const PAST_ROOM = { long: 'rgb(251 113 133 / 0.45)', tight: 'rgb(251 191 36 / 0.28)' } as const;
export { estimatedWords };

/** What a dub line's part says: the whole line, or a cut line's own words. */
const partText = (u: SyncPreviewUnit, p: LinePart, parts: number) =>
  parts > 1
    ? estimatedWords(u)
        .slice(p.first, p.last + 1)
        .map((w) => w.text)
        .join(' ')
    : u.text;

/**
 * When a line is short, as server/lib/syncDub.js decides it (isShortLine), so a
 * wording typed here is judged the way the preview and the sync judge it.
 */
export const isShort = isShortSpeech;

/** Which way a line's wording has to change: fewer words to fit its slot, or more to fill the original speech. */
export type RewriteDirection = 'shorter' | 'longer' | 'same';

/** What a wording of each direction is called. */
export const wordingKind = (direction: RewriteDirection) => (direction === 'longer' ? 'fuller' : direction === 'same' ? 'other' : 'shorter');

/** The most of a line a shorter wording should cut (server/lib/syncRewrite.js MAX_CUT_SHARE). */
const MAX_CUT_SHARE = 0.35;

/**
 * True when a long line would lose more than a third of itself to fit: fewer
 * words would change what it says, so its timing should change instead.
 */
export const deepCut = (unit: SyncPreviewUnit) =>
  directionFor(unit) === 'shorter' && unit.wantSeconds === undefined && unit.targetChars < unit.text.trim().length * (1 - MAX_CUT_SHARE);

/** Wordings a retake or a synced line is offered at once, in the Takes and Sync panels. */
export const LINE_OPTIONS = 2;
/** Wordings a line in Review is offered when the user asks: one, quick; Another asks for the next. */
const REVIEW_OPTIONS = 1;
/** How long a wording asked for ahead of the click stays good, and how many are held. */
const AHEAD_FOR_MS = 5 * 60 * 1000;
const AHEAD_KEPT = 12;
/**
 * Earlier wordings sent back with a new request, so new ones read differently
 * and none comes back twice: a user may ask for a line as often as they like.
 */
export const MAX_TRIED = 30;

/** Fetches the preview again whenever the script, the precision or the rate change. */
export const useSyncPreview = ({
  enabled,
  segments,
  precision,
  join,
  charsPerSecond,
  speakerRates,
  placedShare,
  sourceDuration,
}: {
  enabled: boolean;
  segments: AudioSegment[];
  precision: SyncPrecision;
  join?: SyncJoinSettings;
  charsPerSecond: number;
  /** Characters a second of the speakers whose voices speak at their own rate. */
  speakerRates?: Record<string, number>;
  /** The share of a read the last sync left once it placed its lines (syncedPlacedShare); omitted before any sync. */
  placedShare?: number;
  sourceDuration: number;
}) => {
  // By value, so a new object with the same rates doesn't fetch again.
  const speakerRatesKey = JSON.stringify(speakerRates || {});
  const [preview, setPreview] = useState<SyncPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // The preview runs again on every pause in typing: one popup per run of failures, not one per keystroke.
  const failing = useRef(false);
  // What was last asked for, by value: an unchanged request is never sent again, so a new object with the
  // same content (or a re-render from the answer itself) can't turn into a retry loop against the rate limit.
  const lastAsked = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled || segments.length === 0) {
      lastAsked.current = null;
      return;
    }
    const controller = new AbortController();
    // Typing in the script changes the segments on every key; wait for a pause.
    const timer = window.setTimeout(() => {
      const request = { segments, precision, join, charsPerSecond, speakerRates: JSON.parse(speakerRatesKey), placedShare, sourceDuration };
      const key = JSON.stringify(request);
      if (key === lastAsked.current) return;
      lastAsked.current = key;
      setLoading(true);
      previewSync(request, { signal: controller.signal })
        .then((next) => {
          setPreview(next);
          setError(null);
          failing.current = false;
        })
        .catch((err) => {
          if (controller.signal.aborted) {
            // Cut off by a newer edit, not answered: ask again for it.
            if (lastAsked.current === key) lastAsked.current = null;
            return;
          }
          setError(err?.message || 'The preview could not be worked out.');
          if (!failing.current) reportError(err, { title: 'The sync fit could not be worked out', safe: 'Nothing was voiced or changed. It is tried again as you edit.' });
          failing.current = true;
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [enabled, segments, precision, join, charsPerSecond, speakerRatesKey, placedShare, sourceDuration]);

  return { preview: enabled ? preview : null, error: enabled ? error : null, loading };
};

/** What the user has done with one line that is likely too long, or likely to end early. */
export type LineFixState =
  | { kind: 'idle' }
  /** `count`: how many wordings were asked for. */
  | { kind: 'working'; tried: string[]; count: number }
  /**
   * `issues`: what the meaning check found in the wording being edited, when
   * it is a suggestion the check did not pass. `options`: the wordings the
   * last request brought, to pick between; the text is the one picked, as edited.
   */
  | { kind: 'draft'; text: string; suggested: boolean; tried: string[]; issues?: string[]; options?: LineSuggestion[] }
  | { kind: 'error'; message: string; tried: string[] }
  | { kind: 'used'; text: string; before: Record<string, string>; tried: string[] }
  | { kind: 'kept'; tried: string[] };

/**
 * A line's way of being reworded: fewer words for a long line, more for one
 * that ends early, and for one that fits, other words of about its length.
 */
export const directionFor = (unit: SyncPreviewUnit): RewriteDirection =>
  // A line trimmed on the timeline goes toward its trim; any other, toward its slot or its speech.
  unit.wantSeconds !== undefined
    ? unit.estimate > unit.wantSeconds
      ? 'shorter'
      : 'longer'
    : unit.status === 'short'
      ? 'longer'
      : unit.status === 'long'
        ? 'shorter'
        : 'same';

/**
 * Rewording lines, one at a time or all at once, as Review offers it. Each line's direction comes from how it
 * compares with its source sentence (directionFor) and is kept once work on
 * the line starts: once a fuller wording is used the line is no longer short,
 * but it is still the line that was made fuller.
 */
export const useLineFixes = ({
  onSuggest,
  onCheck,
  onUseLine,
  onRestore,
}: {
  onSuggest: (unit: SyncPreviewUnit, avoid: string[], direction: RewriteDirection, count: number) => Promise<LineSuggestion[]>;
  /** The meaning check of a wording that came back `checking`, run behind it while the user already reads it. */
  onCheck?: (unit: SyncPreviewUnit, option: LineSuggestion, direction: RewriteDirection) => Promise<{ ok: boolean; issues: string[]; backTranslation?: string }>;
  onUseLine: (unit: SyncPreviewUnit, text: string) => Record<string, string>;
  onRestore: (before: Record<string, string>) => void;
}) => {
  const [rows, setRows] = useState<Record<string, LineFixState>>({});
  // A suggestion that comes back after its row changed is dropped.
  const requests = useRef<Record<string, number>>({});
  const directions = useRef<Record<string, RewriteDirection>>({});
  // A used line asked for again keeps what Undo goes back to: the script as it was before the first wording.
  const undoTo = useRef<Record<string, Record<string, string>>>({});
  const directionOf = (unit: SyncPreviewUnit): RewriteDirection => directions.current[unit.key] ?? directionFor(unit);
  const setRow = (unit: SyncPreviewUnit, state: LineFixState) => {
    if (state.kind === 'idle') delete directions.current[unit.key];
    else directions.current[unit.key] = directionOf(unit);
    setRows((r) => ({ ...r, [unit.key]: state }));
  };
  const stateOf = (unit: SyncPreviewUnit): LineFixState => rows[unit.key] || { kind: 'idle' };
  /** Worked on, so it stays listed even once it fits. */
  const worked = (u: SyncPreviewUnit) => stateOf(u).kind !== 'idle';
  /** Not settled yet: no wording used, and not kept as it is. */
  const open = (u: SyncPreviewUnit) => stateOf(u).kind !== 'kept' && stateOf(u).kind !== 'used';
  const notStarted = (u: SyncPreviewUnit) => stateOf(u).kind === 'idle' || stateOf(u).kind === 'error';

  /**
   * Asks for `count` wordings of a line: several when the user asks for that line, one each from Suggest for all.
   * `chosen`: the way the user picked (Shorter, Longer, Same length), in place of the one the line's fit decides.
   */
  /**
   * The meaning check of a quick wording, behind it: once it is back, the
   * wording carries what it says in English, or what the check found changed.
   * A check that fails to run marks the wording as not checked. Dropped when the
   * line was asked for again, or the wording is no longer being edited.
   */
  const checkBehind = async (unit: SyncPreviewUnit, option: LineSuggestion, direction: RewriteDirection, id: number) => {
    let result: { ok: boolean; issues: string[]; backTranslation?: string };
    try {
      result = await onCheck!(unit, option, direction);
    } catch {
      result = { ok: false, issues: ['The meaning could not be checked. Read it against the original before using it.'] };
    }
    if (requests.current[unit.key] !== id) return;
    const checked: LineSuggestion = {
      text: option.text,
      ...(option.over && { over: option.over }),
      ...(result.backTranslation && { backTranslation: result.backTranslation }),
      ...(!result.ok && { issues: result.issues }),
    };
    setRows((r) => {
      const row = r[unit.key];
      if (row?.kind !== 'draft' || !row.options) return r;
      const picked = row.suggested && row.text === option.text;
      return {
        ...r,
        [unit.key]: {
          ...row,
          options: row.options.map((o) => (o.text === option.text ? checked : o)),
          ...(picked && { issues: checked.issues }),
        },
      };
    });
  };
  /**
   * Wordings asked for ahead of the click (2026-11-19): a line that runs long or
   * ends early has its marked way asked for while the user hovers its fit row or
   * opens it, so Shorter or Longer shows it at once (a wording took ~8 s). Only one
   * is asked for at a time, as the gateway answers one request after another and a
   * click must not wait behind a pile of guesses. Each is used once, for the line's
   * words as they were, and only for a few minutes.
   */
  const ahead = useRef(new Map<string, { at: number; options: Promise<LineSuggestion[]> }>());
  const aheadBusy = useRef(false);
  const aheadKey = (unit: SyncPreviewUnit, direction: RewriteDirection) => `${unit.key}|${direction}|${unit.text}`;
  const prefetch = (unit: SyncPreviewUnit) => {
    if (aheadBusy.current || !notStarted(unit) || deepCut(unit) || !unit.text.trim()) return;
    const direction = directionOf(unit);
    if (direction === 'same') return;
    const key = aheadKey(unit, direction);
    const held = ahead.current.get(key);
    if (held && Date.now() - held.at < AHEAD_FOR_MS) return;
    aheadBusy.current = true;
    const options = onSuggest(unit, [], direction, REVIEW_OPTIONS);
    ahead.current.set(key, { at: Date.now(), options });
    for (const [k, entry] of ahead.current) if (Date.now() - entry.at >= AHEAD_FOR_MS || ahead.current.size > AHEAD_KEPT) ahead.current.delete(k);
    options.then(
      () => {
        aheadBusy.current = false;
      },
      () => {
        aheadBusy.current = false;
        ahead.current.delete(key);
      }
    );
  };
  /** The wording asked for ahead for this line and way, taken once; a failed one asks again. */
  const takeAhead = (unit: SyncPreviewUnit, direction: RewriteDirection, tried: string[], count: number) => {
    const key = aheadKey(unit, direction);
    const held = ahead.current.get(key);
    ahead.current.delete(key);
    if (!held || tried.length > 0 || count !== REVIEW_OPTIONS || Date.now() - held.at >= AHEAD_FOR_MS) return onSuggest(unit, tried, direction, count);
    return held.options.catch(() => onSuggest(unit, tried, direction, count));
  };
  const suggest = async (unit: SyncPreviewUnit, count = REVIEW_OPTIONS, chosen?: RewriteDirection) => {
    if (chosen) directions.current[unit.key] = chosen;
    const current = rows[unit.key];
    const tried = current && 'tried' in current ? current.tried : [];
    const direction = directionOf(unit);
    const id = (requests.current[unit.key] || 0) + 1;
    requests.current[unit.key] = id;
    setRow(unit, { kind: 'working', tried, count });
    try {
      const options = await takeAhead(unit, direction, tried, count);
      if (requests.current[unit.key] !== id) return;
      const [first] = options;
      if (first)
        setRow(unit, {
          kind: 'draft',
          text: first.text,
          suggested: true,
          tried: [...tried, ...options.map((o) => o.text)].slice(-MAX_TRIED),
          issues: first.issues,
          options,
        });
      if (first && onCheck) for (const option of options.filter((o) => o.checking)) void checkBehind(unit, option, direction, id);
      if (!first)
        setRow(unit, {
          kind: 'error',
          message: `No usable ${wordingKind(direction)} wording came back. Try again, or edit it yourself.`,
          tried,
        });
    } catch (err: any) {
      if (requests.current[unit.key] !== id) return;
      setRow(unit, { kind: 'error', message: 'No new wording.', tried });
      reportError(err, { title: 'No new wordings', safe: 'The line is unchanged — you can still edit it yourself.' });
    }
  };
  // A line too long to shorten without losing meaning is left for the user to ask for on its own.
  const suggestAll = (list: SyncPreviewUnit[]) => list.filter((unit) => notStarted(unit) && !deepCut(unit)).forEach((unit) => suggest(unit, 1));
  /** Forgets the work on a line, so its direction is decided again: after a new trim, say. */
  const reset = (unit: SyncPreviewUnit) => {
    requests.current[unit.key] = (requests.current[unit.key] || 0) + 1;
    delete undoTo.current[unit.key];
    setRow(unit, { kind: 'idle' });
  };
  /**
   * Leaves the wordings being asked for or edited: back to the wording used
   * before, when the line was asked for again after one, otherwise to nothing.
   */
  const leave = (unit: SyncPreviewUnit) => {
    requests.current[unit.key] = (requests.current[unit.key] || 0) + 1;
    const before = undoTo.current[unit.key];
    const current = rows[unit.key];
    if (before) setRow(unit, { kind: 'used', text: unit.text, before, tried: current && 'tried' in current ? current.tried : [] });
    else setRow(unit, { kind: 'idle' });
  };

  /** What a line's controls need; its direction decides how they read. */
  const controlsFor = (unit: SyncPreviewUnit) => ({
    direction: directionOf(unit),
    state: stateOf(unit),
    /** Asks for the line's marked wording ahead of the click; see prefetch. */
    onPrefetch: () => prefetch(unit),
    /** Wordings of the line, the way the user picked, or with none picked the way its fit decides. */
    onSuggest: (chosen?: RewriteDirection) => suggest(unit, REVIEW_OPTIONS, chosen),
    /**
     * New wordings for a line already settled, from the words it has now. Its
     * direction is the one picked, or worked out again: a long line made to fit is now reworded.
     */
    onSuggestAgain: (chosen?: RewriteDirection) => {
      const current = rows[unit.key];
      if (current?.kind === 'used') undoTo.current[unit.key] = current.before;
      delete directions.current[unit.key];
      suggest(unit, REVIEW_OPTIONS, chosen);
    },
    onStop: () => leave(unit),
    onEdit: () => setRow(unit, { kind: 'draft', text: unit.text, suggested: false, tried: [] }),
    onDraft: (text: string) => {
      const current = rows[unit.key];
      setRow(unit, {
        kind: 'draft',
        text,
        suggested: false,
        tried: current && 'tried' in current ? current.tried : [],
        options: current?.kind === 'draft' ? current.options : undefined,
      });
    },
    /** Takes one of the wordings offered into the draft, in place of what is there. */
    onPick: (option: LineSuggestion) => {
      const current = rows[unit.key];
      if (current?.kind !== 'draft') return;
      setRow(unit, { ...current, text: option.text, suggested: true, issues: option.issues });
    },
    onUse: (text: string) => {
      const current = rows[unit.key];
      const before = onUseLine(unit, text);
      // The first wording's script wins, so Undo goes back to the line as it was before any of them.
      const first = undoTo.current[unit.key];
      delete undoTo.current[unit.key];
      setRow(unit, { kind: 'used', text, before: first ? { ...before, ...first } : before, tried: current && 'tried' in current ? current.tried : [] });
    },
    onKeep: () => {
      const current = rows[unit.key];
      setRow(unit, { kind: 'kept', tried: current && 'tried' in current ? current.tried : [] });
    },
    onUndo: () => {
      const current = rows[unit.key];
      const before = current?.kind === 'used' ? current.before : undoTo.current[unit.key];
      if (before) onRestore(before);
      delete undoTo.current[unit.key];
      setRow(unit, { kind: 'idle' });
    },
  });

  return { directionOf, stateOf, worked, open, notStarted, suggestAll, controlsFor, reset };
};

/** Quick or Expert: how the preview times the dub lines. */
export const EstimateSwitch: React.FC<{ method: EstimateMethod; onChange: (method: EstimateMethod) => void }> = ({ method, onChange }) => (
  <div role="group" aria-label="Estimate" className="flex bg-slate-950 border border-edge rounded-xl p-0.5 gap-0.5">
    {[
      { id: 'quick' as const, label: 'Quick', hint: 'Characters at the voice’s rate: the estimate as it has always been' },
      { id: 'expert' as const, label: 'Expert', hint: 'Syllables at the voice’s rate, with pauses, a fast to slow range and where the lips close' },
    ].map((m) => (
      <button
        key={m.id}
        type="button"
        title={m.hint}
        aria-pressed={method === m.id}
        onClick={() => onChange(m.id)}
        className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-default ${
          method === m.id ? (m.id === 'expert' ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-100') : 'text-slate-400 hover:text-slate-200'
        }`}
      >
        {m.label}
      </button>
    ))}
  </div>
);

/** How long the voice reads a line, after its placed length, when Sync closes it up by a tenth of a second or more. */
export const readNote = (unit: Pick<SyncPreviewUnit, 'read' | 'estimate'>) =>
  unit.read - unit.estimate >= 0.1 ? ` (read in ${unit.read.toFixed(1)} s, closed up by Sync)` : '';

/** What the preview's figures are worked out from, in a few words. */
/** Where an estimate's rate came from, after its value. */
export const RATE_BASIS_NOTE: Record<RateBasis, string> = {
  learned: "learned from this voice's Syncs",
  sync: 'from this dub',
  sample: "from your voice's sample read",
  typical: '(a typical rate)',
};

/**
 * What the preview's rate is and where it came from. `expertBasis` stands for
 * the Expert estimate, which may read at a pace learned from the voice's Syncs
 * (`learnedLines` lines of it) while the Quick one still reads at `basis`.
 */
export const estimateBasis = (preview: SyncPreview, basis: RateBasis, expertBasis: RateBasis = basis, learnedLines?: number) =>
  preview.method === 'expert' && preview.syllablesPerSecond
    ? `${preview.syllablesPerSecond.toFixed(1)} syllables/s ${
        expertBasis === 'learned' && learnedLines ? `and its pauses, learned from ${learnedLines} lines this voice said` : RATE_BASIS_NOTE[expertBasis]
      }`
    : `${preview.charsPerSecond.toFixed(1)} chars/s ${RATE_BASIS_NOTE[basis === 'learned' ? 'sync' : basis]}`;

/**
 * The estimate for a wording: against the line's slot, and against the
 * original speech, which a fuller wording has to fill without running past.
 */
export const fitOf = (text: string, unit: SyncPreviewUnit, cps: number) => {
  // A line the Expert estimate timed is judged by it too, so a suggestion reads the same as the line.
  // Otherwise a wording takes the line's own estimate scaled by syllables, which is how long words take
  // to say: one syllable can be three or four characters in an Indian script (प्र, क्ष्म).
  const lineSyllables = timeLine(unit.text, 1).syllables;
  const seconds = unit.expert
    ? timeLine(text, unit.expert.rate, unit.expert.pauses).seconds
    : lineSyllables > 0 && unit.estimate > 0
      ? (unit.estimate * timeLine(text, 1).syllables) / lineSyllables
      : text.trim().length / cps;
  const over = seconds - unit.slot;
  const short = isShort(seconds, unit.spoken);
  return { seconds, over, fits: over <= 0, short, fills: over <= 0 && !short };
};

/** The small label a line carries: how far past its slot, how early it ends, or that it fits. */
export const linePill = (unit: SyncPreviewUnit, state: LineFixState) => ({
  text:
    state.kind === 'used'
      ? 'fits'
      : unit.status === 'long'
        ? `+${unit.overflow.toFixed(1)} s`
        : unit.status === 'short'
          ? `−${unit.underflow.toFixed(1)} s`
          : unit.status === 'tight'
            ? 'tight'
            : 'fits',
  tone:
    state.kind === 'used' || unit.status === 'fits'
      ? 'bg-emerald-500/15 text-emerald-300'
      : state.kind === 'kept'
        ? 'bg-slate-800 text-slate-300'
        : unit.status === 'short'
          ? 'bg-sky-500/15 text-sky-300'
          : unit.status === 'tight'
            ? 'bg-amber-500/10 text-amber-200'
            : 'bg-amber-500/15 text-amber-300',
});

/** Shown with a suggestion the meaning check did not pass, so the user reads it before using it. */
export const MeaningWarning: React.FC<{ issues: string[] }> = ({ issues }) => (
  <div role="note" className="mb-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[11.5px] text-amber-300 leading-snug">
    <span className="font-semibold">Check the meaning before using this.</span> The closest wording the text model found may differ from the
    original line: {issues.slice(0, 3).join('; ')}.
  </div>
);

/**
 * A wording against the line it would replace, word by word: the new words
 * picked out, and the words it drops listed under it, struck through. Where
 * the two share no word, the wording is shown as it is.
 */
const WordingDiff: React.FC<{ from: string; to: string }> = ({ from, to }) => {
  const a = from.trim().split(/\s+/).filter(Boolean);
  const b = to.trim().split(/\s+/).filter(Boolean);
  // Longest common run of words, from the end, so both lines can be walked from the start.
  const common = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) common[i][j] = a[i] === b[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
  if (common[0][0] === 0) return <span className="block text-[13px] text-slate-100 leading-snug">{to}</span>;
  const words: { text: string; added: boolean }[] = [];
  const dropped: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      words.push({ text: b[j++], added: false });
      i++;
    } else if (common[i + 1][j] >= common[i][j + 1]) dropped.push(a[i++]);
    else words.push({ text: b[j++], added: true });
  }
  while (j < b.length) words.push({ text: b[j++], added: true });
  while (i < a.length) dropped.push(a[i++]);
  return (
    <>
      <span className="block text-[13px] text-slate-100 leading-snug">
        {words.map((w, n) => (
          <React.Fragment key={n}>
            {n > 0 && ' '}
            {w.added ? <span className="rounded-sm bg-sky-400/20 text-sky-100 px-0.5">{w.text}</span> : w.text}
          </React.Fragment>
        ))}
      </span>
      {dropped.length > 0 && (
        <span className="block mt-0.5 text-[11.5px] text-slate-500 line-through leading-snug" title="Words this wording drops">
          {dropped.join(' ')}
        </span>
      )}
    </>
  );
};

const WORDING_CHOICES: { direction: RewriteDirection; label: string; title: string; Icon: LucideIcon }[] = [
  // A tooltip of two or three words (user asked, 2026-12-06): what the button gives, nothing more.
  { direction: 'shorter', label: 'Shorter', title: 'Shorter wording', Icon: ChevronsRightLeft },
  { direction: 'longer', label: 'Longer', title: 'Longer wording', Icon: ChevronsLeftRight },
  { direction: 'same', label: 'Same length', title: 'Same length wording', Icon: Equal },
];

/**
 * Shorter, Longer and Same length for one line: nothing is asked for until one
 * is pressed, and only for this line. The way the line's fit points (directionFor)
 * is marked, never chosen for the user; a line too long to shorten without losing
 * meaning (deepCut) marks none. With `icons` (Review, Mock A 2026-11-27) each
 * is an icon named on hover; since 2026-11-29 the marked one too (user asked):
 * it is told apart only by its blue frame.
 */
export const WordingButtons: React.FC<{
  unit: SyncPreviewUnit;
  onSuggest: (direction: RewriteDirection) => void;
  /** Smaller buttons, for the row under a settled line. */
  compact?: boolean;
  /** Icons only, named on hover; the marked one has a blue frame. */
  icons?: boolean;
  /** With `icons`: the smallest buttons, to sit beside a line's time without moving its words (Turbo's Script). */
  tiny?: boolean;
  className?: string;
}> = ({ unit, onSuggest, compact = false, icons = false, tiny = false, className = '' }) => {
  const natural = directionFor(unit);
  // As icons, a line that fits marks none: Same length is no fix, so it doesn't get the blue frame.
  const marked = deepCut(unit) || (icons && natural === 'same') ? null : natural;
  return (
    <div role="group" aria-label="Ask for wordings of this line" className={`flex flex-wrap items-center ${icons && tiny ? 'gap-0.5' : icons ? 'gap-1' : 'gap-1.5'} ${className}`}>
      {WORDING_CHOICES.map(({ direction, label, title, Icon }) => {
        const isMarked = direction === marked;
        const iconOnly = icons;
        return (
          <button
            key={direction}
            type="button"
            onClick={() => onSuggest(direction)}
            title={title}
            aria-label={iconOnly ? label : undefined}
            className={`${iconOnly && tiny ? 'h-5 w-5 justify-center rounded' : iconOnly ? 'h-6 w-7 justify-center' : compact || icons ? 'h-6 px-2' : 'h-7 px-2.5'} inline-flex items-center gap-1 rounded-md border text-[11.5px] cursor-default transition-colors ${
              isMarked
                ? 'border-indigo-500/60 bg-indigo-500/10 text-indigo-200 hover:bg-indigo-500/20'
                : 'border-edge text-slate-300 hover:bg-slate-800'
            }`}
          >
            {icons && <Icon className={`${tiny ? 'w-3 h-3' : 'w-3.5 h-3.5'} shrink-0`} />}
            {!iconOnly && label}
          </button>
        );
      })}
    </div>
  );
};

export interface LineFixControlsProps {
  unit: SyncPreviewUnit;
  cps: number;
  direction: RewriteDirection;
  state: LineFixState;
  /** Wordings the way picked, or with none picked the way the line's fit decides. */
  onSuggest: (chosen?: RewriteDirection) => void;
  /** New wordings for a line whose wording was used or kept. */
  onSuggestAgain: (chosen?: RewriteDirection) => void;
  onStop: () => void;
  onEdit: () => void;
  onDraft: (text: string) => void;
  onPick: (option: LineSuggestion) => void;
  onUse: (text: string) => void;
  onKeep: () => void;
  onUndo: () => void;
  /** Review (2026-11-29): after a wording is used or kept, Shorter/Longer/Same length and Undo are icons named on hover. */
  icons?: boolean;
}

/**
 * How a line can be reworded, with its draft, Use, Keep and Undo. Asked for
 * one line, the text model offers several wordings to pick from; the one
 * picked goes into the draft to edit. They are all shorter, all fuller or,
 * for a line that fits, all about its length: the direction is decided from
 * the line's source sentence.
 */
export const LineFixControls: React.FC<LineFixControlsProps> = ({
  unit,
  cps,
  direction,
  state,
  onSuggest,
  onSuggestAgain,
  onStop,
  onEdit,
  onDraft,
  onPick,
  onUse,
  onKeep,
  onUndo,
  icons = false,
}) => {
  const longer = direction === 'longer';
  const kind = wordingKind(direction);
  // A line the user may leave as it is: too long, ending early, or off its trim.
  const flagged = unit.status === 'long' || unit.status === 'short' || wantsChange(unit);
  const draftFit = state.kind === 'draft' ? fitOf(state.text, unit, cps) : null;
  /** The suggested wording in the box, while it is as suggested. */
  const pickedOption = state.kind === 'draft' && state.suggested ? state.options?.find((o) => o.text === state.text) : undefined;
  const changed = state.kind === 'draft' && state.text.trim() !== '' && state.text.trim() !== unit.text.trim();
  const want = unit.wantSeconds;
  const draftBadge = !draftFit
    ? null
    : want !== undefined
      ? {
          good: draftFit.fits && Math.abs(draftFit.seconds - want) <= TRIM_TOLERANCE,
          text: `About ${draftFit.seconds.toFixed(1)} s · your trim ${want.toFixed(1)} s${draftFit.fits ? '' : ` · +${draftFit.over.toFixed(1)} s past its slot`}`,
        }
    : !draftFit.fits
      ? { good: false, text: `${direction === 'shorter' ? 'Still about' : 'About'} ${draftFit.seconds.toFixed(1)} s · +${draftFit.over.toFixed(1)} s past its slot` }
      : longer
        ? draftFit.short
          ? { good: false, text: `Still about ${draftFit.seconds.toFixed(1)} s of ${unit.spoken.toFixed(1)} s · ends early` }
          : { good: true, text: `Now about ${draftFit.seconds.toFixed(1)} s of ${unit.spoken.toFixed(1)} s · fills` }
        : { good: true, text: `Now about ${draftFit.seconds.toFixed(1)} s · fits` };

  return (
    <>
      {(state.kind === 'idle' || state.kind === 'error') && direction === 'shorter' && deepCut(unit) && (
        <p className="mt-2 text-[11.5px] text-amber-300 leading-snug">
          To fit, this line would lose more than a third of its words, and with them some of what it says. Give it more time instead: drag
          the end of its bar on the timeline, or join it with the line beside it.
        </p>
      )}
      {(state.kind === 'idle' || state.kind === 'error') && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {state.kind === 'error' && (
            <button
              type="button"
              onClick={() => onSuggest()}
              className="h-7 px-2.5 rounded-md border border-slate-700 bg-slate-950/60 hover:bg-slate-800 text-xs font-medium text-slate-200 cursor-default"
            >
              Try again
            </button>
          )}
          <WordingButtons unit={unit} onSuggest={onSuggest} />
          <button
            type="button"
            onClick={onEdit}
            className="h-7 px-2.5 flex items-center gap-1 rounded-md border border-edge hover:bg-slate-800 text-xs text-slate-300 cursor-default"
          >
            <Pencil className="w-3 h-3" /> Edit it myself
          </button>
          {flagged && (
            <button type="button" onClick={onKeep} className="h-7 px-2 rounded-md text-[11.5px] text-slate-400 hover:text-slate-200 cursor-default">
              Keep as is
            </button>
          )}
          {state.kind === 'error' && <span className="text-[11.5px] text-rose-300">{state.message}</span>}
        </div>
      )}

      {state.kind === 'working' && (
        // About as tall as the answer will be, so what is under it moves once, at the click, and not again when it comes.
        <div role="status" className={`mt-2 flex flex-wrap content-start items-center gap-2 rounded-lg border border-edge bg-slate-950/60 p-2.5 text-xs text-slate-300 ${state.count > 1 ? 'min-h-[18rem]' : 'min-h-[9.5rem]'}`}>
          <Loader2 className="w-3.5 h-3.5 text-cyan-300 animate-spin" /> Asking the text model for{' '}
          {state.count > 1 ? `${state.count} ${kind} wordings` : `a${kind === 'other' ? 'n' : ''} ${kind} wording`}…
          <button type="button" onClick={onStop} className="ml-1 h-6 px-2 rounded-md border border-edge hover:bg-slate-800 text-[11.5px] text-slate-400 cursor-default">
            Stop
          </button>
        </div>
      )}

      {state.kind === 'draft' && draftBadge && (
        <div className="mt-2 rounded-lg border border-edge bg-slate-950/60 p-2.5">
          {state.options && state.options.length > 1 && (
            <div className="mb-2">
              <span className="block text-[10.5px] uppercase tracking-wide font-semibold text-slate-500 mb-1">
                {state.options.length} {kind} wordings · pick one, then edit it if you like
              </span>
              <div role="radiogroup" aria-label="Suggested wordings" className="flex flex-col gap-1">
                {state.options.map((option, i) => {
                  const picked = option.text === state.text;
                  const fit = fitOf(option.text, unit, cps);
                  const good = want !== undefined ? fit.fits && Math.abs(fit.seconds - want) <= TRIM_TOLERANCE : longer ? fit.fills : fit.fits;
                  return (
                    <button
                      key={option.text}
                      type="button"
                      role="radio"
                      aria-checked={picked}
                      onClick={() => onPick(option)}
                      className={`flex items-start gap-2 rounded-md border px-2 py-1.5 text-left cursor-default ${
                        picked ? 'border-indigo-500 bg-indigo-500/10' : 'border-edge hover:bg-slate-800/70'
                      }`}
                    >
                      <span
                        className={`shrink-0 mt-0.5 w-4 h-4 rounded-full border text-[9.5px] font-semibold flex items-center justify-center tabular-nums ${
                          picked ? 'border-indigo-400 bg-indigo-500 text-white' : 'border-slate-600 text-slate-400'
                        }`}
                      >
                        {i + 1}
                      </span>
                      <span className="flex-1 min-w-0">
                        <WordingDiff from={unit.text} to={option.text} />
                        {/* Its line is there while the meaning is checked, so the answer moves nothing. */}
                        {(option.checking || option.backTranslation || option.issues) && (
                          <span
                            className="block mt-0.5 min-h-[1lh] truncate text-[11.5px] text-slate-500 leading-snug"
                            title={option.backTranslation && `This wording translated back into English, without the original line in view: ${option.backTranslation}`}
                          >
                            {option.backTranslation && `Says: ${option.backTranslation}`}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 flex flex-col items-end gap-0.5">
                        <span
                          className={`text-[10.5px] font-semibold px-1.5 rounded tabular-nums ${
                            good ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'
                          }`}
                        >
                          ≈{fit.seconds.toFixed(1)} s · {!fit.fits ? 'long' : good ? (longer ? 'fills' : 'fits') : want !== undefined ? 'off your trim' : 'ends early'}
                        </span>
                        {option.over && !fit.fits && (
                          <span className="text-[10.5px] text-amber-300" title="No wording fit its time; this one is closest. Trim a word or two.">
                            ~{option.over} syllable{option.over === 1 ? '' : 's'} long
                          </span>
                        )}
                        {option.issues && <span className="text-[10.5px] text-amber-300">check meaning</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <label className="block text-[10.5px] uppercase tracking-wide font-semibold text-slate-500 mb-1" htmlFor={`preview-line-${unit.key}`}>
            {state.options && state.options.length > 1
              ? state.suggested
                ? 'Picked wording'
                : 'Your wording'
              : state.suggested
                ? `Suggested ${kind === 'other' ? '' : `${kind} `}line`
                : 'Your wording'}
            {/* Beside the label, on its line: the box and its buttons stay put while the meaning is checked. */}
            {pickedOption?.checking && (
              <span role="status" className="float-right flex items-center gap-1.5 normal-case tracking-normal font-normal text-[11.5px] leading-[1.35] text-slate-500">
                <Loader2 className="w-3 h-3 animate-spin" /> Checking the meaning against the original…
              </span>
            )}
          </label>
          {pickedOption && (state.options?.length ?? 0) < 2 && (pickedOption.checking || pickedOption.backTranslation || pickedOption.issues) && (
            <p className="mb-1 min-h-[1lh] truncate text-[11.5px] text-slate-500 leading-snug" title={pickedOption.backTranslation && `This wording translated back into English, without the original line in view: ${pickedOption.backTranslation}`}>
              {pickedOption.backTranslation && `Says: ${pickedOption.backTranslation}`}
            </p>
          )}
          <PhoneticTextarea
            id={`preview-line-${unit.key}`}
            value={state.text}
            onChange={onDraft}
            rows={2}
            className="w-full resize-y bg-slate-900 border border-edge rounded-md px-2 py-1.5 text-[13px] text-slate-100 leading-snug focus:outline-none focus:border-indigo-500"
          />
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onUse(state.text.trim())}
              disabled={!changed}
              className="h-7 px-2.5 flex items-center gap-1 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed cursor-default"
              title="Put this wording into the script"
            >
              <Check className="w-3.5 h-3.5" /> Use this line
            </button>
            <button
              type="button"
              onClick={() => onSuggest()}
              className="h-7 px-2 rounded-md border border-edge hover:bg-slate-800 text-[11.5px] text-slate-300 cursor-default"
            >
              {state.options && state.options.length > 0 ? 'Another' : 'Suggest one'}
            </button>
            <button
              type="button"
              onClick={flagged ? onKeep : onUndo}
              className="h-7 px-2 flex items-center gap-1 rounded-md text-[11.5px] text-slate-400 hover:text-slate-200 cursor-default"
            >
              <X className="w-3 h-3" /> {flagged ? 'Keep as is' : 'Cancel'}
            </button>
            <span className="ml-auto text-[11px] text-slate-500 tabular-nums">
              {state.text.trim().length} / {unit.text.trim().length} characters
            </span>
            <span
              className={`text-[11px] font-semibold px-2 py-0.5 rounded-md tabular-nums ${
                draftBadge.good ? 'bg-emerald-500/15 text-emerald-300' : longer && draftFit?.fits ? 'bg-sky-500/15 text-sky-300' : 'bg-amber-500/15 text-amber-300'
              }`}
            >
              {draftBadge.text}
            </span>
          </div>
          {/* Under the buttons: it comes with the check's answer, when the hand is on its way to Use this line. */}
          {state.suggested && state.issues && (
            <div className="mt-2 -mb-1.5">
              <MeaningWarning issues={state.issues} />
            </div>
          )}
        </div>
      )}

      {(state.kind === 'used' || state.kind === 'kept') && (
        <div className="mt-2 flex items-center gap-2">
          <span
            className={`text-[11.5px] font-semibold px-2 py-0.5 rounded-md ${
              state.kind === 'used' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-300'
            }`}
          >
            {state.kind === 'used'
              ? longer
                ? `About ${fitOf(state.text, unit, cps).seconds.toFixed(1)} s of ${unit.spoken.toFixed(1)} s of original speech`
                : `About ${fitOf(state.text, unit, cps).seconds.toFixed(1)} s for a ${unit.slot.toFixed(1)} s slot`
              : 'Kept'}
          </span>
          <WordingButtons unit={unit} onSuggest={onSuggestAgain} compact icons={icons} />
          <button
            type="button"
            onClick={onUndo}
            title={icons ? 'Undo: back to the line as it was' : undefined}
            aria-label={icons ? 'Undo' : undefined}
            className={`${icons ? 'h-6 w-7 justify-center' : 'h-6 px-2'} flex items-center gap-1 rounded-md border border-edge hover:bg-slate-800 text-[11.5px] text-slate-300 cursor-default`}
          >
            <RotateCcw className={icons ? 'w-3.5 h-3.5' : 'w-3 h-3'} />
            {!icons && 'Undo'}
          </button>
        </div>
      )}
    </>
  );
};

/** A line being edited is never narrower than this on the lane, in pixels, so there is room to type. */
const EDITOR_MIN_PX = 160;
/** The smallest the words being typed get while they fit the bar; past it the box scrolls. */
const EDITOR_MIN_FONT_PX = 9;

/**
 * A dub line's words typed in its bar (Bars), with phonetic typing: Roman
 * letters become the dub language's script as each word ends. Its length is
 * guessed again on every key, from its letters against the line's estimate,
 * and drawn behind it against the line's room (red past it); the real
 * estimate comes once it is saved. Enter or leaving the box saves, Esc
 * puts the line back.
 */
const BarLineEditor: React.FC<{
  unit: SyncPreviewUnit;
  text: string;
  onChange: (text: string) => void;
  /** `text`: the words as they stand in the box. `late`: a word's better spelling that came after the box was left. */
  onDone: (save: boolean, text: string, late?: boolean) => void;
  start: number;
  room: number;
  pct: (t: number) => number;
}> = ({ unit, text, onChange, onDone, start, room, pct }) => {
  const area = useRef<HTMLTextAreaElement>(null);
  const done = useRef<'saved' | 'dropped' | null>(null);
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = save ? 'saved' : 'dropped';
    onDone(save, area.current?.value ?? text);
  };
  const hue = hueOf(unit.index);
  const was = letterCount(unit.text);
  const now = letterCount(text);
  // The line's own estimate, scaled by its letters: a guess until it is saved and worked out again.
  const seconds = was > 0 ? (unit.estimate * now) / was : now * 0.08;
  const end = start + seconds;
  const slot = room - start;
  const over = end - room;
  useEffect(() => {
    // Two frames on: the click that picked the line moves focus to its cue in the list a frame later (pickReviewLine).
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const el = area.current;
        if (!el) return;
        el.focus({ preventScroll: true });
        el.setSelectionRange(el.value.length, el.value.length);
      });
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  // The words fit the bar as they are typed: smaller only when they must be.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    let size = 13;
    el.style.fontSize = `${size}px`;
    while (size > EDITOR_MIN_FONT_PX && el.scrollHeight > el.clientHeight + 1) {
      size -= 0.5;
      el.style.fontSize = `${size}px`;
    }
  }, [text]);
  return (
    <>
      {/* The line's guessed length behind the box: its colour inside its room, red past it */}
      <span
        aria-hidden="true"
        className="absolute top-1.5 bottom-1.5 rounded-l pointer-events-none"
        style={{ left: `${pct(start)}%`, width: `${Math.max(0, pct(Math.min(end, room)) - pct(start))}%`, background: withAlpha(hue, 0.3) }}
      />
      {over > 0 && (
        <span
          aria-hidden="true"
          className="absolute top-1.5 bottom-1.5 rounded-r pointer-events-none bg-rose-500/35"
          style={{ left: `${pct(room)}%`, width: `${pct(end) - pct(room)}%` }}
        />
      )}
      <span
        className="absolute z-30 top-1 bottom-1 flex flex-col rounded border-2 border-indigo-300 bg-slate-950/40"
        style={{ left: `${pct(start)}%`, width: `${Math.max(pct(end), pct(room)) - pct(start)}%`, minWidth: EDITOR_MIN_PX }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <PhoneticTextarea
          ref={area}
          aria-label={`Line ${unit.index + 1}: the dub's words`}
          value={text}
          onChange={(value) => {
            if (!done.current) onChange(value);
            else if (done.current === 'saved') onDone(true, value, true);
          }}
          spellCheck={false}
          className="flex-1 min-h-0 w-full resize-none overflow-y-auto select-text bg-transparent px-1.5 pt-0.5 leading-[1.15] text-slate-50 focus:outline-none"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              e.stopPropagation();
              finish(true);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              finish(false);
            }
          }}
          onBlur={(e) => {
            // Focus going to the spellings list stays in the edit; anywhere else saves.
            if (e.relatedTarget instanceof Node && e.currentTarget.parentElement?.contains(e.relatedTarget)) return;
            finish(true);
          }}
        />
        <span className="shrink-0 overflow-hidden whitespace-nowrap px-1.5 pb-px font-mono text-[9.5px] leading-[12px] tabular-nums" style={{ color: over > 0 ? '#fda4af' : hue }}>
          ≈{seconds.toFixed(1)} s{over > 0 ? ` · +${over.toFixed(1)} s` : ''} / {slot.toFixed(1)} s · Enter saves · Esc puts it back
        </span>
      </span>
    </>
  );
};

/** A part of a line being dragged on the dub lane: the line, the part (LinePart.index), and where its first word would be heard; null is where Sync puts it. */
export interface PlaceDrag {
  key: string;
  part: number;
  start: number | null;
}

/** A line being stretched on the dub lane: its speed now, and where its first word is heard when its left edge is dragged. */
export interface StretchDraft {
  key: string;
  rate: number;
  start?: number | null;
}

/** A stretch's colour by how it sounds: none when natural, amber when quick or dragged, red when rushed. */
export const RATE_TONE = { natural: null, quick: '#fbbf24', rushed: '#fb7185', slow: '#fbbf24' } as const;
const rateText = (rate: number) => `${rate.toFixed(2)}×`;

/** A dragged start this close to a snap point, in pixels, lands on it. */
const SNAP_PX = 8;
/** Where no words are written the cut is by time: pointed this close to a pause in the dub, in pixels, it goes there. */
const PAUSE_CUT_PX = 16;
/** And this close to a gap between two words, in pixels, the scissors come out. */
const TIME_CUT_PX = 9;
/** Rested this long on one of the original's pauses its card comes, and it goes this long after the pointer left both. */
const CARD_IN_MS = 180;
const CARD_OUT_MS = 220;
/** A line's words stay inside its room only while the room is this wide, in pixels: in less none could be read. */
const WORDS_MIN_PX = 20;
/** They start after the red of the line before only while this much is left to write them in: with less they stand on it. */
const CLEAR_OF_RED_PX = 40;
/** The Mark pauses button's side, in pixels. */
const PAUSE_BUTTON_PX = 22;
const PauseMarkIcon = () => (
  <svg viewBox="0 0 12 12" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <path d="M4 2v8M8 2v8" />
  </svg>
);
/** Two parts pushed together. */
const JoinIcon = () => (
  <svg viewBox="0 0 24 24" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2 12h7M6 8.5 9.5 12 6 15.5M22 12h-7M18 8.5 14.5 12 18 15.5" />
  </svg>
);

/** A gap between two words of a part, where it can be cut. */
interface CutGap {
  /** The word before it, by index into the line's estimated words. */
  k: number;
  /** Where it falls on the timeline, and how far into the line. */
  t: number;
  into: number;
  /** Letters of the line said before it (as DubPlace cuts count them). */
  letters: number;
  /** The word before it ends with a comma or full stop. */
  punct: boolean;
  /** How long the original speaker pauses there, when they do (a pause Sync doesn't cut at now). */
  srcPause: number | null;
}
/** Where the pointer would cut a line: the gap, its part, and whether the scissors are out there. */
interface CutPick extends CutGap {
  key: string;
  part: number;
  armed: boolean;
  /** Where the gap is among the words as written in the clip; null where they aren't, and the cut is by time. */
  text: TextGap | null;
}

/** The word said when `letters` letters of a line are: the one before that gap. */
const gapAfter = (words: { text: string }[], letters: number) => {
  let said = 0;
  return words.findIndex((w) => (said += letterCount(w.text)) >= letters);
};

/** What is behind a dub clip at `t`, as one solid colour, for a notch to look cut out of it: the line's column, lit while it is heard, or the bare lane past its end. */
const groundOf = (u: SyncPreviewUnit, t: number, lit: boolean) => {
  if (t < u.srcStart || t > u.srcEnd) return '#0e0f11';
  const column = blendOf(hueOf(u.index), '#0e0f11', 0.075);
  return lit ? `linear-gradient(rgb(255 255 255 / 0.065) 0 0), ${column}` : column;
};

/** Every gap between two words of part `p`, where it could be cut. */
const gapsOf = (u: SyncPreviewUnit, p: LinePart): CutGap[] => {
  const words = estimatedWords(u);
  const gaps: CutGap[] = [];
  let letters = words.slice(0, p.first).reduce((sum, w) => sum + letterCount(w.text), 0);
  for (let k = p.first; k < p.last && k + 1 < words.length; k++) {
    letters += letterCount(words[k].text);
    const into = (words[k].end + words[k + 1].start) / 2;
    const mark = u.pauseMarks?.find((m) => m.letters === letters && m.state !== 'cut');
    gaps.push({ k, t: p.start + into - p.from, into, letters, punct: PAUSE_MARK.test(words[k].text), srcPause: mark ? mark.seconds : null });
  }
  return gaps;
};

const isTyping = (target: EventTarget | null) => {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable));
};

/**
 * The dub lane of a sync preview: each line where Sync will start it, as long
 * as it is likely to last once placed, as a quiet clip in the line's colour on
 * its column (review/LineColumns.tsx, which has its number, seconds and room).
 * What runs past its room is red (faint amber while only tight). A picked line
 * gets a handle to drag its end to the length it should take (a trim).
 * Positions are on the window from `windowStart`, `windowSeconds` wide; `drag`
 * and `setDrag` hold a trim in progress, so the caller can spell it out.
 *
 * Where the original pauses, the line shows what Sync does: two clips when it
 * cuts, a notch top and bottom when it cuts only if the voice pauses, a faint
 * line when it doesn't (the Pauses layer); pointed at, a card has the choice.
 *
 * Given onPlace and onCut, a line can be placed by hand (services/linePlaces.ts):
 * dragged to where its first word should be heard, snapping to the original's
 * words and stopping at the lines either side; cut into parts placed on their
 * own with the scissors that come out between two words, or S; joined again
 * with the button in the cut; put back where Sync puts it with Backspace. A placed part shows a flag, and a dashed outline where Sync
 * would have put it.
 */
export const DubEstimateLane: React.FC<{
  units: SyncPreviewUnit[];
  windowStart: number;
  windowSeconds: number;
  selectedKey?: string | null;
  currentKey?: string | null;
  onSelect?: (unit: SyncPreviewUnit) => void;
  onTrim?: (unit: SyncPreviewUnit, seconds: number) => void;
  drag?: { key: string; seconds: number } | null;
  setDrag?: (drag: { key: string; seconds: number } | null) => void;
  onDragStart?: () => void;
  /** Puts the part of a line after `letters` letters (LinePart.letters) where its first word is heard, or back where Sync puts it with null. */
  onPlace?: (unit: SyncPreviewUnit, letters: number, start: number | null) => void;
  /** Cuts a line after `letters` letters, or joins it there again. */
  onCut?: (unit: SyncPreviewUnit, letters: number, on: boolean) => void;
  /** What to do at one of the original's pauses, by the letters said before it. For a cut, `start`: where the rest of the line starts, or null for right after. */
  onPauseChoice?: (unit: SyncPreviewUnit, letters: number, choice: PauseChoice, start: number | null) => void;
  /** A part being dragged, held by the caller so the fit follows it. */
  placeDrag?: PlaceDrag | null;
  setPlaceDrag?: (drag: PlaceDrag | null) => void;
  /** Where the original's words start: a dragged part snaps to them. */
  snapTimes?: number[];
  /**
   * Stretches a line by its edges: read at `rate` times as fast (pitch kept),
   * its first word moved to `start` when its left edge was dragged. 1 takes
   * the stretch off. Without it the edges don't stretch.
   */
  onStretch?: (unit: SyncPreviewUnit, rate: number, start?: number | null) => void;
  /** A stretch being dragged, held by the caller so the fit follows it. */
  stretchDraft?: StretchDraft | null;
  setStretchDraft?: (draft: StretchDraft | null) => void;
  /**
   * What the lane shows besides the lines: what runs past its room on every
   * line (else only on the picked one), and what it does at the original's
   * pauses. With `pauses` off the lines are told apart by their colour alone.
   */
  layers?: { fit: boolean; pauses?: boolean };
  /** Where a stretched line's speed shows: on the line always (On line), or only while it is dragged (Card, which has it below). */
  rateMarks?: 'always' | 'drag';
  /**
   * Bars: a double-click on a line types its words in the bar (phonetic
   * typing), called with the new words once saved. Without it a double-click
   * zooms to the line, as in the other views.
   */
  onEditLine?: (unit: SyncPreviewUnit, text: string) => void;
  /**
   * The lines' cues, with the original's word timings: in Bars a line is
   * split, as its original above, at the marks of the pauses it reads on
   * through, and a line with no mark for one of them says so.
   */
  segments?: AudioSegment[];
  /** Bars: a line with no mark for its original's pauses gets a button that puts them in (Mark pauses), words unchanged. */
  onMarkPauses?: (unit: SyncPreviewUnit) => void;
  /** Lines being marked now, by key. */
  marking?: ReadonlySet<string>;
  /** Lines Mark pauses found no place in (the word order differs), by key. */
  unmarkable?: ReadonlySet<string>;
  /** Lines the app looked for places in by itself and found none, by key: shown in amber, to look at or ask again. */
  noPlace?: ReadonlySet<string>;
  /** Lines the translation (Flow) left without a pause because the speaker was only searching for a word there, by key. */
  searched?: ReadonlySet<string>;
}> = ({
  units,
  windowStart,
  windowSeconds: WINDOW_SECONDS,
  selectedKey,
  currentKey,
  onSelect,
  onTrim,
  drag = null,
  setDrag,
  onDragStart,
  onPlace,
  onCut,
  onPauseChoice,
  placeDrag = null,
  setPlaceDrag,
  snapTimes = [],
  onStretch,
  stretchDraft = null,
  setStretchDraft,
  layers = { fit: true },
  rateMarks = 'always',
  onEditLine,
  segments,
  onMarkPauses,
  marking,
  unmarkable,
  noPlace,
  searched,
}) => {
  /** The line whose words are being typed in its bar, and what they are so far. */
  const [editing, setEditing] = useState<{ key: string; text: string } | null>(null);
  const editable = Boolean(onEditLine);
  /** Colour alone: nothing at the original's pauses until the Pauses layer is on (pointed at, they still have their card). */
  const quiet = layers.pauses === false;
  /** A line's speed is marked on it: stretched (On line), or being stretched now. */
  const marksRate = (u: SyncPreviewUnit) => stretchDraft?.key === u.key || (rateMarks === 'always' && Math.abs((u.rate ?? 1) - 1) >= 0.005);
  const pct = (t: number) => ((t - windowStart) / WINDOW_SECONDS) * 100;
  // The Mark pauses button and the words are in pixels, so the lane's width is needed.
  const [probe, laneWidth] = useLaneWidth();
  const pxPerSecond = WINDOW_SECONDS > 0 ? laneWidth / WINDOW_SECONDS : 0;
  const { clip } = LANE_ROWS;
  /** Zoomed in enough to write the words. */
  const readable = pxPerSecond >= WORDS_PX_PER_SECOND;
  // Each line's estimated words, worked out once per set of lines: a cut line's part writes only its own.
  const wordsByLine = useMemo(() => new Map(units.map((u) => [u.key, estimatedWords(u)])), [units]);
  const end = windowStart + WINDOW_SECONDS * 2;
  const partsOf = useMemo(() => new Map(units.map((u) => [u.key, lanePartsOf(u)])), [units]);
  // Each line's marks of the original's pauses it reads on through, and how many pauses it has no mark for.
  const splitsOf = useMemo(() => {
    if (!segments?.length) return null;
    const byId = new Map(segments.map((seg) => [String(seg.id), seg]));
    return new Map(
      units.map((u) => {
        const cues = u.cueIds.map((id) => byId.get(String(id))).filter((seg): seg is AudioSegment => Boolean(seg));
        const chunks = sourceChunksOf(u, cues);
        const pauses = chunks.flatMap((c) => (c.after ? [c.after] : []));
        return [u.key, { stops: pauseStopsOf(u, chunks), read: pauses.flatMap((a) => (a.meet === 'read' && a.letters !== null ? [a.letters] : [])), unmarked: pauses.filter((a) => a.meet === 'none').length }];
      })
    );
  }, [segments, units]);
  /** Each cue's number in the list, for a line's tooltip. */
  const cueNumbers = useMemo(() => cueNumbersOf(segments), [segments]);
  const lastEnd = (u: SyncPreviewUnit) => {
    const parts = partsOf.get(u.key) ?? lanePartsOf(u);
    return partEnd(parts[parts.length - 1]);
  };
  /** Where each line is among all of them: the ones beside it count, drawn or not, or its words would be laid out anew as those scroll in. */
  const placeOf = useMemo(() => new Map(units.map((u, i) => [u.key, i])), [units]);
  const visible = units.filter((u) => {
    const parts = partsOf.get(u.key) ?? [];
    return Math.max(u.srcEnd, lastEnd(u)) >= windowStart && Math.min(u.srcStart, parts[0]?.start ?? u.srcStart) <= end;
  });
  /** Seconds on the timeline under `clientX` on the lane. */
  const timeAt = (clientX: number, lane: Element) => {
    const r = lane.getBoundingClientRect();
    return windowStart + ((clientX - r.left) / Math.max(1, r.width)) * WINDOW_SECONDS;
  };
  /** A trim from where the pointer is over the dub lane, held to the line's slot, snapping to the end of the original speech. */
  const trimAt = (u: SyncPreviewUnit, clientX: number, lane: Element) => {
    const seconds = timeAt(clientX, lane) - (u.dubStart ?? u.srcStart);
    const snapped = Math.abs(seconds - u.spoken) <= 0.15 ? u.spoken : Math.round(seconds * 10) / 10;
    return Math.max(MIN_TRIM_SECONDS, Math.min(u.slot, snapped));
  };

  // ---- Placing by hand ----
  /** The lines and window as last drawn, for the key handler and a drag in progress. */
  const latest = useRef({ units, partsOf, windowStart, WINDOW_SECONDS });
  latest.current = { units, partsOf, windowStart, WINDOW_SECONDS };
  /** Where a part may start: after the part before it (by the same speaker) ends, before the next one starts. */
  const rangeOf = (u: SyncPreviewUnit, p: LinePart) => {
    let lo = 0;
    let hi = Infinity;
    for (const o of units) {
      if (u.speaker && o.speaker && o.speaker !== u.speaker) continue;
      for (const q of partsOf.get(o.key) ?? []) {
        if (o.key === u.key && q.index === p.index) continue;
        const own = o.key === u.key;
        const before = own ? q.index < p.index : o.index < u.index;
        if (before) lo = Math.max(lo, partEnd(q) + (own ? PART_GAP_SECONDS : LINE_GAP_SECONDS));
        // A later part of the same line isn't run into; a later line's start is, as a long line runs into it.
        else hi = Math.min(hi, own ? q.start - PART_GAP_SECONDS - (p.to - p.from) : q.start - LINE_GAP_SECONDS);
      }
    }
    return { lo: Math.min(lo, p.auto), hi: Math.max(hi, p.auto) };
  };
  /** Where a part dragged to `wanted` lands: on an original word or its own Sync place when close, inside its range. Null is Sync's place. */
  const placeAt = (u: SyncPreviewUnit, p: LinePart, wanted: number, lane: Element) => {
    const reach = SNAP_PX / Math.max(1, lane.getBoundingClientRect().width / WINDOW_SECONDS);
    let t = wanted;
    let snapped: number | null = null;
    for (const s of [p.auto, ...snapTimes]) {
      if (Math.abs(s - wanted) < reach && (snapped === null || Math.abs(s - wanted) < Math.abs(snapped - wanted))) snapped = s;
    }
    if (snapped !== null) t = snapped;
    const { lo, hi } = rangeOf(u, p);
    const held = Math.min(hi, Math.max(lo, t));
    if (held !== t) snapped = null;
    return { start: Math.abs(held - p.auto) < 0.01 ? null : Math.round(held * 1000) / 1000, snapped };
  };
  /**
   * Where part `p` would be cut with the pointer there: at the gap between two
   * words nearest it as they are written in the clip; where none are written
   * (zoomed out, a sliver of a clip), at the gap nearest in time, or a pause
   * close by. Armed (the scissors are out) only close to the gap.
   */
  const cutAt = (u: SyncPreviewUnit, p: LinePart, clientX: number, clientY: number, bar: Element): CutPick | null => {
    if (p.last <= p.first) return null;
    const box = bar.getBoundingClientRect();
    const gaps = gapsOf(u, p);
    const pieces = [...bar.querySelectorAll<HTMLElement>('[data-first]')].map((piece) => ({
      first: Number(piece.dataset.first),
      left: piece.getBoundingClientRect().left - box.left,
      words: [...piece.querySelectorAll<HTMLElement>('[data-k]')].flatMap((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 ? [{ k: Number(el.dataset.k), left: r.left - box.left, right: r.right - box.left, top: r.top - box.top, bottom: r.bottom - box.top }] : [];
      }),
    }));
    if (pieces.some((piece) => piece.words.length > 0)) {
      const near = nearestGap(gapsInText(pieces, box.height), clientX - box.left, clientY - box.top);
      const gap = near && gaps.find((g) => g.k === near.gap.k);
      if (near && gap) return { ...gap, key: u.key, part: p.index, armed: near.away <= SCISSORS_PX, text: near.gap };
    }
    let best: { gap: CutGap; d: number } | null = null;
    let pause: { gap: CutGap; d: number } | null = null;
    for (const gap of gaps) {
      const d = Math.abs((gap.t - p.start) * pxPerSecond - (clientX - box.left));
      if (!best || d < best.d) best = { gap, d };
      if ((gap.punct || gap.srcPause !== null) && d < PAUSE_CUT_PX && (!pause || d < pause.d)) pause = { gap, d };
    }
    const pick = pause && best && best.d > TIME_CUT_PX / 2 ? pause : best;
    // Zoomed out past reading, a gap is a pixel or two from the next: S still cuts, but no scissors come out.
    return pick && { ...pick.gap, key: u.key, part: p.index, armed: readable && pick.d <= TIME_CUT_PX, text: null };
  };

  /** A press on a part: dragged past a few pixels it moves; let go where it was, it was a click. */
  const press = useRef<{ key: string; part: number; letters: number; x0: number; grab: number; moved: boolean; start: number | null } | null>(null);
  const clickHandled = useRef(false);
  const [guide, setGuide] = useState<number | null>(null);
  /** The part under the pointer, for S and Backspace, and where S would cut it. */
  const hover = useRef<{ key: string; part: number; clientX: number; clientY: number; bar: Element } | null>(null);
  const [cutPreview, setCutPreview] = useState<CutPick | null>(null);
  /** When the last click cut a line: the double-click it makes doesn't zoom or edit too. */
  const lastCut = useRef(0);
  const scissors = cutPreview?.armed && !placeDrag && !stretchDraft ? cutPreview : null;
  const cutHere = (u: SyncPreviewUnit, letters: number) => {
    onCut?.(u, letters, true);
    lastCut.current = Date.now();
    hover.current = null;
    setCutPreview(null);
  };
  // ---- The original's pauses ----
  /** The pause whose card is open: its line, its letters, and its place on the screen. */
  const [card, setCard] = useState<{ key: string; letters: number; x: number; top: number } | null>(null);
  /** The pause under the pointer, for S. */
  const stopHover = useRef<{ key: string; letters: number } | null>(null);
  const cardTimer = useRef(0);
  const later = (ms: number, run: () => void) => {
    window.clearTimeout(cardTimer.current);
    cardTimer.current = window.setTimeout(run, ms);
  };
  useEffect(() => () => window.clearTimeout(cardTimer.current), []);
  const closeCard = useCallback(() => {
    window.clearTimeout(cardTimer.current);
    setCard(null);
  }, []);
  const openCard = (key: string, letters: number, at: Element) => {
    const r = at.getBoundingClientRect();
    setCard({ key, letters, x: r.left + r.width / 2, top: r.top });
  };
  // Scrolled or zoomed, the pause is somewhere else: its card goes.
  useEffect(() => closeCard(), [windowStart, WINDOW_SECONDS, closeCard]);
  // A choice opens or closes the cut: the card stays over the pause.
  useLayoutEffect(() => {
    if (!card) return;
    const at = document.querySelector(`[data-pause-stop="${CSS.escape(`${card.key}|${card.letters}`)}"]`)?.getBoundingClientRect();
    if (at && Math.abs(at.left + at.width / 2 - card.x) > 1) setCard({ ...card, x: at.left + at.width / 2, top: at.top });
  }, [units]); // eslint-disable-line react-hooks/exhaustive-deps
  const cardUnit = card && !placeDrag && !stretchDraft ? units.find((u) => u.key === card.key) : undefined;
  const cardStop = cardUnit && splitsOf?.get(cardUnit.key)?.stops.get(card!.letters);
  /** Does what was chosen for a pause. A cut starts the rest of the line where the speaker starts again, unless the part before is still being said. */
  const choosePause = (u: SyncPreviewUnit, stop: PauseStop, choice: PauseChoice) => {
    const parts = partsOf.get(u.key) ?? lanePartsOf(u);
    const words = wordsByLine.get(u.key) ?? [];
    const k = gapAfter(words, stop.letters);
    const p = parts.find((q) => k >= q.first && k <= q.last);
    const free = p && words[k] ? p.start + (k < p.last ? words[k + 1].start : words[k].end) - p.from : Infinity;
    onPauseChoice?.(u, stop.letters, choice, stop.resume !== null && stop.resume > free ? stop.resume : null);
  };
  /** The place of a pause on the lane: pointed at (or focused) it opens its card. Presses on it don't drag or pick the line. */
  const pauseSpot = (u: SyncPreviewUnit, stop: PauseStop, style: React.CSSProperties, line: boolean) => (
    <button
      key={`stop-${stop.letters}`}
      type="button"
      data-dub-line={u.key}
      data-pause-stop={`${u.key}|${stop.letters}`}
      aria-label={`The original pauses ${stop.seconds.toFixed(1)} seconds here: cut the dub or not`}
      aria-expanded={card?.key === u.key && card.letters === stop.letters}
      className="group/stop absolute z-10 -translate-x-1/2 flex justify-center cursor-default outline-none"
      style={{ ...clip, ...style }}
      onPointerEnter={(e) => {
        stopHover.current = { key: u.key, letters: stop.letters };
        const at = e.currentTarget;
        if (e.buttons === 0) later(CARD_IN_MS, () => openCard(u.key, stop.letters, at));
      }}
      onPointerLeave={() => {
        stopHover.current = null;
        later(CARD_OUT_MS, () => setCard(null));
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        window.clearTimeout(cardTimer.current);
        openCard(u.key, stop.letters, e.currentTarget);
      }}
    >
      {line && (
        <span className="my-2 w-[1.5px] rounded-full bg-slate-50 opacity-0 transition-opacity duration-100 group-hover/stop:opacity-100 group-aria-expanded/stop:opacity-100 group-focus-visible/stop:opacity-100" />
      )}
    </button>
  );
  const hovered = () => {
    const h = hover.current;
    if (!h) return null;
    const u = latest.current.units.find((x) => x.key === h.key);
    const p = u ? latest.current.partsOf.get(u.key)?.find((q) => q.index === h.part) : undefined;
    return u && p ? { u, p, h } : null;
  };
  useEffect(() => {
    if (!onCut && !onPlace) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || isTyping(e.target)) return;
      const sKey = e.key.toLowerCase() === 's' || e.code === 'KeyS';
      // On one of the original's pauses, S is its Cut.
      const stop = stopHover.current && splitsOf?.get(stopHover.current.key)?.stops.get(stopHover.current.letters);
      const stopUnit = stop && units.find((u) => u.key === stopHover.current?.key);
      if (sKey && stop && stopUnit && onPauseChoice) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (stop.state !== 'mine') choosePause(stopUnit, stop, 'cut');
        return;
      }
      const at = hovered();
      if (!at) return;
      // Over a dub line these keys are the line's: they don't reach Review's own S (split a cue at the playhead).
      // By the key's place too, so S still cuts with a Bangla or Hindi keyboard on.
      if (onCut && sKey) {
        const cut = cutAt(at.u, at.p, at.h.clientX, at.h.clientY, at.h.bar);
        if (!cut) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        cutHere(at.u, cut.letters);
      } else if (onPlace && (e.key === 'Backspace' || e.key === 'Delete') && at.p.placed) {
        e.preventDefault();
        e.stopImmediatePropagation();
        onPlace(at.u, at.p.letters, null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  /** Words `from` to `to` of a line, each by its index for cutAt to find. With the scissors out, the two they part stand out from the rest. */
  const wordsOf = (u: SyncPreviewUnit, from: number, to: number, cutting: CutPick | null) => {
    const words = wordsByLine.get(u.key) ?? [];
    // A comma only the voice gets is in its own colour: the script has none there.
    const commas = u.voiceCommas?.length ? new Set(u.voiceCommas) : null;
    let through = 0;
    const own = commas ? words.map((w) => commas.has((through += letterCount(w.text))) && w.text.endsWith(',')) : null;
    const voiceOnly = (k: number) => own?.[k] === true;
    return words.slice(from, to + 1).map((w, n) => {
      const k = from + n;
      const beside = cutting && (k === cutting.k || k === cutting.k + 1);
      return (
        <React.Fragment key={k}>
          {n > 0 && ' '}
          <span data-k={k} className={`transition-opacity duration-100 ${beside ? 'text-white' : cutting ? 'opacity-45' : ''}`}>
            {voiceOnly(k) ? (
              <>
                {w.text.slice(0, -1)}
                <span className="font-bold text-indigo-300">,</span>
              </>
            ) : (
              w.text
            )}
          </span>
        </React.Fragment>
      );
    });
  };

  // ---- Stretching by the edges ----
  /** A press on a line's edge: its side, and the line as it was when the drag began. */
  const stretchPress = useRef<{ key: string; side: 'L' | 'R'; rate: number; speech: number; gaps: number; start: number; end: number; lo: number; moved: boolean; x0: number } | null>(null);
  const stretchTo = (u: SyncPreviewUnit, clientX: number, lane: Element): StretchDraft | null => {
    const held = stretchPress.current;
    if (!held) return null;
    const t = timeAt(clientX, lane);
    // A left edge never jumps right on its own: it stops at the line before, or where it already is.
    const start = held.side === 'L' ? Math.max(held.lo, Math.min(held.end - 0.1, t)) : held.start;
    const end = held.side === 'R' ? Math.max(held.start + 0.1, t) : held.end;
    // Only the words stretch: the gaps between a cut line's parts stay as they are.
    const speech = Math.max(0.05, end - start - held.gaps);
    const rate = Math.round(Math.min(MAX_LINE_RATE, Math.max(MIN_LINE_RATE, (held.rate * held.speech) / speech)) * 100) / 100;
    return { key: u.key, rate, ...(held.side === 'L' && { start: Math.round(start * 1000) / 1000 }) };
  };
  const stretchEdge = (u: SyncPreviewUnit, parts: LinePart[], side: 'L' | 'R') => {
    if (!onStretch || !setStretchDraft) return null;
    const start = parts[0].start;
    const end = partEnd(parts[parts.length - 1]);
    const rate = u.rate ?? 1;
    const live = stretchDraft?.key === u.key;
    return (
      <span
        key={`edge-${side}`}
        title={`Drag to stretch the line: faster or slower, the words and the pitch stay (now ${rateText(rate)})\nDouble-click: back to 1×`}
        className="absolute z-20 top-1.5 bottom-1.5 w-2.5 -ml-[5px] cursor-ew-resize touch-none group/edge"
        style={{ left: `${pct(side === 'L' ? start : end)}%` }}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => {
          e.stopPropagation();
          stretchPress.current = null;
          setStretchDraft(null);
          onStretch(u, 1);
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          const speech = parts.reduce((sum, p) => sum + (p.to - p.from), 0);
          stretchPress.current = { key: u.key, side, rate, speech, gaps: Math.max(0, end - start - speech), start, end, lo: Math.min(rangeOf(u, parts[0]).lo, start), moved: false, x0: e.clientX };
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // A pointer that is already gone: the press ends with it.
          }
        }}
        onPointerMove={(e) => {
          const held = stretchPress.current;
          const lane = e.currentTarget.parentElement;
          if (!held || held.key !== u.key || held.side !== side || !lane) return;
          if (!held.moved && Math.abs(e.clientX - held.x0) < 3) return;
          if (!held.moved) onDragStart?.();
          held.moved = true;
          const next = stretchTo(u, e.clientX, lane);
          if (next) setStretchDraft(next);
        }}
        onPointerUp={(e) => {
          const held = stretchPress.current;
          const lane = e.currentTarget.parentElement;
          // Worked out while the press is still held: stretchTo reads it.
          const next = held?.moved && lane ? stretchTo(u, e.clientX, lane) : null;
          stretchPress.current = null;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
          setStretchDraft(null);
          if (next) onStretch(u, next.rate, side === 'L' ? next.start : undefined);
        }}
        onPointerCancel={() => {
          stretchPress.current = null;
          setStretchDraft(null);
        }}
      >
        <span
          className={`absolute inset-y-[18%] left-1/2 -ml-[1.5px] w-[3px] rounded-full bg-slate-100 transition-opacity ${
            live ? 'opacity-90' : 'opacity-0 group-hover/edge:opacity-90'
          }`}
        />
      </span>
    );
  };
  return (
    <>
      <span ref={probe} aria-hidden="true" className="hidden" />
      {visible.map((u) => {
        const at = placeOf.get(u.key) ?? -1;
        const over = u.estimate - u.slot;
        const hue = hueOf(u.index);
        const selected = u.key === selectedKey;
        const parts = partsOf.get(u.key) ?? lanePartsOf(u);
        const cut = parts.length > 1;
        const start = parts[0].start;
        const finish = lastEnd(u);
        const room = roomEnd(u);
        // The time past the room is marked from the last part's own room: a part moved into clear time has a room of its own.
        const lastRoom = partRoomEnd(u, parts[parts.length - 1]);
        const trim = cut ? undefined : drag?.key === u.key ? drag.seconds : u.wantSeconds;
        const handleAt = trim ?? Math.min(u.estimate, u.slot);
        const cues = cueRange(u, cueNumbers);
        const title = `${cues ? `Cue ${cues.join('–')} · line` : 'Line'} ${u.index + 1}\n${u.text}\n${u.real ? `${u.estimate.toFixed(1)} s, as the voice read it` : `About ${u.estimate.toFixed(1)} s`}${readNote(u)}${
          u.expert && !u.real ? ` (${u.expert.low.toFixed(1)} to ${u.expert.high.toFixed(1)} s, ${u.expert.syllables} syllables)` : ''
        } · slot ${u.slot.toFixed(1)} s${over > 0 ? ` · +${over.toFixed(1)} s` : ''}${
          u.wantSeconds !== undefined ? ` · your trim ${u.wantSeconds.toFixed(1)} s` : ''
        }${onSelect ? '\nClick to pick this line' : ''}${onPlace ? ' · drag to move it' : ''}${onCut ? '\nPoint between two words for the scissors, or press S, to cut it there' : ''}`;
        // Its fit is drawn with the Fit layer on, and always on the line picked or being stretched.
        const showFit = layers.fit || selected || stretchDraft?.key === u.key;
        /** Seconds clear after its dub, before the next line's: room for the Mark pauses button beside it. */
        const nextStart = units[at + 1] ? (partsOf.get(units[at + 1].key)?.[0].start ?? Infinity) : Infinity;
        const clear = nextStart - finish;
        /** Where the line before runs on to over this one, in red: the words keep clear of it. */
        const before = units[at - 1];
        const redUntil = before && before.estimate > before.slot && (layers.fit || before.key === selectedKey || stretchDraft?.key === before.key) ? lastEnd(before) : -Infinity;
        if (editable && editing?.key === u.key)
          return (
            <BarLineEditor
              key={u.key}
              unit={u}
              text={editing.text}
              onChange={(text) => setEditing({ key: u.key, text })}
              onDone={(save, typed, late) => {
                const text = typed.replace(/\s+/g, ' ').trim();
                if (!late) setEditing(null);
                if (save && text && text !== u.text.trim()) onEditLine?.(u, text);
              }}
              start={start}
              room={room}
              pct={pct}
            />
          );
        return (
          <React.Fragment key={u.key}>
            {parts.map((p) => {
              const length = p.to - p.from;
              const width = pct(p.start + length) - pct(p.start);
              const dragging = placeDrag?.key === u.key && placeDrag.part === p.index;
              // Past this share of the part it runs over the line's room.
              const inRoom = length > 0 ? Math.min(1, Math.max(0, (partRoomEnd(u, p) - p.start) / length)) : 1;
              /** The scissors are out over this part. */
              const cutting = scissors?.key === u.key && scissors.part === p.index ? scissors : null;
              // The part in pieces where the original pauses and it reads on.
              const split = splitsOf?.get(u.key);
              /** The original's pause this part starts after, when it is cut there. */
              const cutStop = p.index > 0 ? split?.stops.get(p.letters) : undefined;
              /** Started where the speaker starts again, as Sync would: not a place of the user's. */
              const placed = p.placed && !(cutStop && cutStop.resume !== null && Math.abs(p.start - cutStop.resume) < 0.02);
              /** The original's pauses inside this part, and when each is. */
              const inside = split?.stops.size ? gapsOf(u, p).flatMap((g) => { const stop = split.stops.get(g.letters); return stop ? [{ stop, t: g.t }] : []; }) : [];
              const pieces = length <= 0 ? [] : split?.read.length ? partPiecesOf(u, p, split.read) : [{ from: 0, to: length, first: p.first, last: p.last }];
              const unmarked = readable && p.index === parts.length - 1 ? split?.unmarked ?? 0 : 0;
              /** The Mark pauses button stands beside the clip; with no room there, inside its end, and the words keep clear of it. */
              const beside = clear * pxPerSecond >= PAUSE_BUTTON_PX + 8;
              const pick =
                onSelect
                  ? (e: React.MouseEvent) => {
                      e.stopPropagation();
                      if (clickHandled.current) {
                        clickHandled.current = false;
                        return;
                      }
                      // The second click of a double-click on the scissors: the cut is made, the line isn't picked too.
                      if (Date.now() - lastCut.current < 400) return;
                      onSelect(u);
                    }
                  : undefined;
              return (
                <React.Fragment key={`${u.key}-${p.index}`}>
                  {/* Where Sync would put a placed part: while dragging, and on the picked line */}
                  {(dragging || (placed && selected)) && (
                    <span
                      aria-hidden="true"
                      className="absolute rounded-md border border-dashed pointer-events-none"
                      style={{ ...clip, left: `${pct(p.auto)}%`, width: `${Math.max(0.3, pct(p.auto + length) - pct(p.auto))}%`, borderColor: withAlpha(hue, 0.6) }}
                    />
                  )}
                  <span
                    data-dub-line={u.key}
                    title={`${title}${placed ? `\nPlaced by you, ${signedSeconds(p.start - p.auto)} from where Sync puts it · Backspace puts it back` : ''}${
                      editable ? '\nDouble-click to edit its words' : ''
                    }`}
                    onClick={pick}
                    onDoubleClick={(e) => {
                      // The double-click of a quick cut is only that cut: it doesn't zoom or open the words too.
                      if (Date.now() - lastCut.current < 600) {
                        e.stopPropagation();
                        return;
                      }
                      if (!editable) return;
                      // Here a double-click types in the bar instead of zooming to the line.
                      e.stopPropagation();
                      press.current = null;
                      setPlaceDrag?.(null);
                      setEditing({ key: u.key, text: u.text });
                    }}
                    onPointerDown={
                      onPlace && setPlaceDrag
                        ? (e) => {
                            if (e.button !== 0) return;
                            const lane = e.currentTarget.parentElement;
                            if (!lane) return;
                            press.current = { key: u.key, part: p.index, letters: p.letters, x0: e.clientX, grab: timeAt(e.clientX, lane) - p.start, moved: false, start: null };
                            try {
                              e.currentTarget.setPointerCapture(e.pointerId);
                            } catch {
                              // A pointer that is already gone: the press ends with it.
                            }
                          }
                        : undefined
                    }
                    onPointerMove={(e) => {
                      const lane = e.currentTarget.parentElement;
                      if (!lane) return;
                      const held = press.current;
                      if (held && held.key === u.key && held.part === p.index && setPlaceDrag) {
                        if (!held.moved && Math.abs(e.clientX - held.x0) < 3) return;
                        if (!held.moved) onDragStart?.();
                        held.moved = true;
                        const at = placeAt(u, p, timeAt(e.clientX, lane) - held.grab, lane);
                        held.start = at.start;
                        setGuide(at.snapped);
                        setPlaceDrag({ key: u.key, part: p.index, start: at.start });
                        return;
                      }
                      hover.current = { key: u.key, part: p.index, clientX: e.clientX, clientY: e.clientY, bar: e.currentTarget };
                      if (!onCut) return;
                      const next = cutAt(u, p, e.clientX, e.clientY, e.currentTarget);
                      setCutPreview((was) =>
                        was && next && was.key === next.key && was.part === next.part && was.k === next.k && was.armed === next.armed && was.t === next.t && was.text?.x === next.text?.x ? was : next
                      );
                    }}
                    onPointerUp={(e) => {
                      const held = press.current;
                      press.current = null;
                      if (!held) return;
                      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
                      if (held.moved) {
                        // The click that follows a drag doesn't pick the line too.
                        clickHandled.current = true;
                        onPlace?.(u, held.letters, held.start);
                      }
                      setPlaceDrag?.(null);
                      setGuide(null);
                    }}
                    onPointerCancel={() => {
                      press.current = null;
                      setPlaceDrag?.(null);
                      setGuide(null);
                    }}
                    onPointerLeave={(e) => {
                      // Onto the scissors, which stand on the clip's edge: they stay out.
                      if (press.current || (e.relatedTarget instanceof Element && e.relatedTarget.closest('[data-scissors]'))) return;
                      hover.current = null;
                      setCutPreview(null);
                    }}
                    className="absolute overflow-hidden rounded-[7px] touch-none cursor-default"
                    style={{
                      ...clip,
                      left: `${pct(p.start)}%`,
                      width: `${Math.max(0.1, width)}%`,
                      background: blendOf(hue, '#18191c', 0.27),
                      boxShadow: selected && u.key !== currentKey ? SELECTED_RING : undefined,
                    }}
                  >
                    {/* Its words, broken between words, smaller only when they must be. Where the original pauses and the dub reads on, a piece per stretch of the original with a thin seam between. */}
                    {pieces.map((piece, n) => {
                      const wide = (piece.to - piece.from) * pxPerSecond;
                      const button = unmarked > 0 && !beside && n === pieces.length - 1 && wide >= PAUSE_BUTTON_PX * 2 ? PAUSE_BUTTON_PX : 0;
                      // Past the line's room, under the next one's clip and where the one before runs over it there are no words, so all of them can be read; unless that leaves no room to write in.
                      const from = p.start + piece.from;
                      const roomTo = Math.min(nextStart > from ? nextStart : Infinity, over > 0 ? p.start + length * inRoom : Infinity);
                      const covered = Math.max(0, p.start + piece.to - Math.max(from, roomTo)) * pxPerSecond;
                      const right = wide - covered >= WORDS_MIN_PX ? covered : 0;
                      const room = wide - right;
                      const pad = room < 40 ? 1 : room < 60 ? 3 : 8;
                      const red = Math.max(0, redUntil - from) * pxPerSecond;
                      const left = room - red >= CLEAR_OF_RED_PX ? red : 0;
                      const padding = `0 ${Math.round(right + pad + button)}px 0 ${Math.round(left + pad)}px`;
                      return (
                        <span key={n} data-first={piece.first} className="absolute inset-y-0 pointer-events-none" style={{ left: `${(piece.from / length) * 100}%`, width: `${((piece.to - piece.from) / length) * 100}%` }}>
                          {readable && wide >= FIT_TEXT_MIN_WIDTH_PX && (
                            <FitText
                              maxPx={14}
                              lineHeight={1.42}
                              // Over the red of the line before, for a clip too narrow to keep clear of it; but never over the next line's clip.
                              className={`justify-center font-medium transition-colors duration-200 ${right === covered ? 'z-[7]' : ''} ${u.key === currentKey ? 'text-white' : 'text-slate-200'}`}
                              style={{ inset: '3px 0', padding }}
                              fitKey={`${partText(u, p, parts.length)}|${piece.first}|${piece.last}|${padding}`}
                            >
                              {wordsOf(u, piece.first, piece.last, cutting)}
                            </FitText>
                          )}
                        </span>
                      );
                    })}
                    {/* While dragged, how far it is from Sync's place */}
                    {(dragging || (p.index === 0 && marksRate(u))) && (
                      <span className="absolute z-20 left-1 top-1 rounded bg-slate-100 px-1 text-[10px] font-medium leading-[14px] text-slate-950 tabular-nums pointer-events-none whitespace-nowrap">
                        {dragging ? (p.placed ? signedSeconds(p.start - p.auto) : 'Sync places it') : `${rateText(u.rate ?? 1)} · ${u.estimate.toFixed(1)} s`}
                      </span>
                    )}
                  </span>
                  {/* Past its room: over the next line's clip too, as that is what it runs into */}
                  {showFit && over > 0 && inRoom < 1 && (
                    <span
                      aria-hidden="true"
                      className="absolute z-[6] rounded-r-[7px] pointer-events-none"
                      style={{
                        ...clip,
                        left: `${pct(p.start + length * inRoom)}%`,
                        width: `${pct(p.start + length) - pct(p.start + length * inRoom)}%`,
                        background: u.status === 'long' ? PAST_ROOM.long : PAST_ROOM.tight,
                      }}
                    />
                  )}
                  {/* The original's pauses the line isn't cut at: a notch where Sync cuts only if the voice pauses, a faint line where it reads on */}
                  {inside.map(({ stop, t }) => (
                    <React.Fragment key={stop.letters}>
                      {!quiet && readable && stop.state === 'maybe' && [clip.top - 5, clip.top + clip.height - 5].map((top) => (
                        <span
                          key={top}
                          aria-hidden="true"
                          className="absolute z-[5] w-2.5 h-2.5 -ml-[5px] rounded-full pointer-events-none"
                          style={{ left: `${pct(t)}%`, top, background: groundOf(u, t, u.key === currentKey) }}
                        />
                      ))}
                      {!quiet && readable && stop.state !== 'maybe' && (
                        <span aria-hidden="true" className="absolute z-[5] w-px bg-white/20 pointer-events-none" style={{ left: `${pct(t)}%`, top: clip.top + 12, height: clip.height - 24 }} />
                      )}
                      {onPauseChoice && readable && !placeDrag && !stretchDraft && pauseSpot(u, stop, { left: `${pct(t)}%`, width: 14 }, true)}
                    </React.Fragment>
                  ))}
                  {/* A line with no mark for a pause of its original: the original is split there, the dub can't be. Mark pauses puts the marks in, its words as they are. */}
                  {unmarked > 0 && (beside || width * laneWidth >= PAUSE_BUTTON_PX * 200) && (
                    <span
                      className="absolute z-10 flex items-center"
                      style={{ ...clip, left: beside ? `calc(${pct(finish)}% + 5px)` : `calc(${pct(nextStart > p.start ? Math.min(finish, nextStart) : finish)}% - ${PAUSE_BUTTON_PX + 3}px)` }}
                    >
                      {onMarkPauses && !unmarkable?.has(u.key) ? (
                        <button
                          type="button"
                          aria-label="Mark pauses"
                          disabled={marking?.has(u.key)}
                          title={marking?.has(u.key) ? 'Marking pauses…' : noPlace?.has(u.key) ? `Pause without a place\nThe original pauses ${unmarked === 1 ? 'once' : `${unmarked} times`} in this line, but no place in the dub line's word order matches, so the voice reads on. Reword the line so it can stop there, or click to look again; no word changes.` : searched?.has(u.key) ? `Pause left out\nThe speaker seems to stop here only to find the next word, so the voice reads on. Click to put the pause in; no word changes.` : `Mark pauses\nThe original pauses ${unmarked === 1 ? 'once' : `${unmarked} times`} in this line, but the dub line has no mark for ${unmarked === 1 ? 'it' : 'them'}, so it isn't split there. Click to put the marks in; no word changes.`}
                          onPointerDown={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onMarkPauses(u);
                          }}
                          className={`grid place-items-center rounded-md ${noPlace?.has(u.key) && !marking?.has(u.key) ? 'text-amber-400' : 'text-slate-400'} cursor-default hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400`}
                          style={{ width: PAUSE_BUTTON_PX, height: PAUSE_BUTTON_PX }}
                        >
                          {marking?.has(u.key) ? <Loader2 className="w-3 h-3 animate-spin" /> : <PauseMarkIcon />}
                        </button>
                      ) : (
                        <span
                          title={
                            unmarkable?.has(u.key)
                              ? `No place for marks\nThe original pauses here, but the line's word order puts the ideas on the other side of the pause, so no place in it matches. It reads on through; Sync doesn't cut it there.`
                              : `No pause marks\nThe original pauses ${unmarked === 1 ? 'once' : `${unmarked} times`} in this line, but the dub line has no mark for ${unmarked === 1 ? 'it' : 'them'} (edited by hand, or translated before pauses were marked), so it isn't split there. Translate it again to split it.`
                          }
                          className="grid place-items-center text-slate-600"
                          style={{ width: PAUSE_BUTTON_PX, height: PAUSE_BUTTON_PX }}
                        >
                          <PauseMarkIcon />
                        </span>
                      )}
                    </span>
                  )}
                  {/* A cut: at one of the original's pauses it has that pause's card, elsewhere a button that joins it again */}
                  {p.index > 0 &&
                    !placeDrag &&
                    !stretchDraft &&
                    (() => {
                      const before = partEnd(parts[p.index - 1]);
                      const place: React.CSSProperties = { left: `${(pct(before) + pct(p.start)) / 2}%`, width: `max(14px, calc(${Math.max(0, pct(p.start) - pct(before))}% + 4px))` };
                      if (cutStop && onPauseChoice && readable) return pauseSpot(u, cutStop, place, false);
                      if (!onCut) return null;
                      return (
                        <span
                          data-dub-line={u.key}
                          title={p.atPause ? 'Cut at a pause' : "Cut where the voice doesn't pause: it may stop mid-sentence"}
                          className="group/join absolute z-10 -translate-x-1/2 flex items-center justify-center cursor-default"
                          style={{ ...clip, ...place }}
                          onDoubleClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            aria-label="Join the two parts"
                            title="Join the two parts"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (Date.now() - lastCut.current < 400) return;
                              onCut(u, p.letters, false);
                            }}
                            className="relative shrink-0 grid place-items-center w-[22px] h-[22px] rounded-full bg-slate-700 text-white shadow-lg shadow-black/40 opacity-0 pointer-events-none transition-opacity duration-100 cursor-default group-hover/join:opacity-100 group-hover/join:pointer-events-auto hover:bg-slate-600 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400"
                          >
                            <JoinIcon />
                          </button>
                        </span>
                      );
                    })()}
                </React.Fragment>
              );
            })}
            {/* Stretched: a line under it, in the colour of how the speed sounds */}
            {marksRate(u) && (
              <span
                aria-hidden="true"
                className="absolute bottom-0 h-[2px] rounded-full pointer-events-none"
                style={{
                  left: `${pct(start)}%`,
                  width: `${Math.max(0.3, pct(finish) - pct(start))}%`,
                  background: RATE_TONE[rateZone(u.rate ?? 1)] ?? withAlpha(hue, 0.55),
                }}
              />
            )}
            {stretchEdge(u, parts, 'L')}
            {stretchEdge(u, parts, 'R')}
            {/* Pointed at: a small notch on the clip's edge where a cut sounds best, after a comma (the original's pauses have their own marks) */}
            {cutPreview?.key === u.key &&
              !placeDrag &&
              !stretchDraft &&
              (() => {
                const p = parts.find((q) => q.index === cutPreview.part);
                if (!p) return null;
                const edge = clip.top;
                /** Where the scissors stand: between the two words, or, with no words written, at their time. */
                const text = scissors?.text ?? null;
                const left = scissors && (text ? `calc(${pct(p.start)}% + ${text.x}px)` : `${pct(scissors.t)}%`);
                const words = wordsByLine.get(u.key) ?? [];
                return (
                  <>
                    {readable &&
                      gapsOf(u, p)
                      .filter((g) => (g.punct || g.srcPause !== null) && !(onPauseChoice && splitsOf?.get(u.key)?.stops.has(g.letters)))
                      .map((g) => (
                        <span
                          key={`notch-${g.k}`}
                          aria-hidden="true"
                          className="absolute z-10 w-[9px] h-[5px] -ml-[4.5px] bg-[#0e0f11] pointer-events-none"
                          style={{ left: `${pct(g.t)}%`, top: edge, clipPath: 'polygon(0 0, 100% 0, 50% 100%)' }}
                        />
                      ))}
                    {scissors && left && (
                      <>
                        {text ? (
                          <>
                            <span
                              aria-hidden="true"
                              className="absolute z-20 w-[1.5px] -ml-[0.75px] rounded-full bg-slate-50 pointer-events-none"
                              style={{ left, top: edge + (text.low ? text.top : 0), height: text.low ? clip.height - text.top : text.bottom }}
                            />
                            {/* When that is: the words are laid out to be read, not in time */}
                            <span aria-hidden="true" className="absolute z-20 w-0.5 h-[7px] -ml-px rounded-b-sm bg-slate-50 pointer-events-none" style={{ left: `${pct(scissors.t)}%`, top: edge }} />
                          </>
                        ) : (
                          <>
                            <span aria-hidden="true" className="absolute z-20 w-[5px] -ml-[2.5px] border-x-2 border-[#0e0f11] bg-slate-50 pointer-events-none" style={{ left, top: edge, height: clip.height }} />
                            <span
                              aria-hidden="true"
                              className="absolute z-30 -translate-x-1/2 rounded-[5px] bg-slate-950 px-1.5 text-[12px] leading-[18px] text-white whitespace-nowrap pointer-events-none"
                              style={{ left, top: edge - 34 }}
                            >
                              {words[scissors.k]?.text} <span className="text-slate-500">|</span> {words[scissors.k + 1]?.text}
                            </span>
                          </>
                        )}
                        <button
                          type="button"
                          data-scissors=""
                          data-dub-line={u.key}
                          tabIndex={-1}
                          aria-label={`Cut between “${words[scissors.k]?.text ?? ''}” and “${words[scissors.k + 1]?.text ?? ''}”`}
                          title={`Cut here (S)${scissors.srcPause !== null ? ` · the original pauses ${scissors.srcPause.toFixed(1)} s here` : ''}`}
                          onPointerDown={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            cutHere(u, scissors.letters);
                          }}
                          onPointerLeave={(e) => {
                            if (e.relatedTarget instanceof Element && e.relatedTarget.closest('[data-dub-line]')?.getAttribute('data-dub-line') === u.key) return;
                            hover.current = null;
                            setCutPreview(null);
                          }}
                          className="absolute z-30 grid place-items-center w-[22px] h-[22px] -ml-[11px] rounded-full bg-slate-50 text-slate-950 shadow-lg shadow-black/50 cursor-default hover:scale-110 transition-transform duration-100 before:absolute before:-inset-1 before:rounded-full"
                          style={{ left, top: text?.low ? edge + clip.height - 16 : edge - 14 }}
                        >
                          <Scissors className="w-3 h-3" strokeWidth={2.4} />
                        </button>
                      </>
                    )}
                  </>
                );
              })()}
            {trim !== undefined && (
              <span
                aria-hidden="true"
                className={`absolute top-0.5 bottom-0.5 rounded pointer-events-none ${TRIM_BOX}`}
                style={{ left: `${pct(start)}%`, width: `${Math.max(0.3, pct(start + trim) - pct(start))}%` }}
              />
            )}
            {selected && !cut && onTrim && setDrag && (
              <span
                role="slider"
                tabIndex={0}
                aria-label="Trim out: the length this line should take"
                aria-valuemin={MIN_TRIM_SECONDS}
                aria-valuemax={Math.round(u.slot * 10) / 10}
                aria-valuenow={Math.round(handleAt * 10) / 10}
                aria-valuetext={`${handleAt.toFixed(1)} seconds`}
                title="Drag to the length this line should take"
                className="absolute z-10 top-0 bottom-0 w-2 -ml-1 rounded-sm bg-indigo-300 hover:bg-indigo-200 cursor-ew-resize touch-none focus:outline-none focus:ring-2 focus:ring-indigo-400"
                style={{ left: `${pct(start + handleAt)}%` }}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // A pointer that is already gone: the drag still follows moves over the handle.
                  }
                  onDragStart?.();
                  setDrag({ key: u.key, seconds: handleAt });
                }}
                onPointerMove={(e) => {
                  if (drag?.key !== u.key || !e.currentTarget.parentElement) return;
                  setDrag({ key: u.key, seconds: trimAt(u, e.clientX, e.currentTarget.parentElement) });
                }}
                onPointerUp={(e) => {
                  if (drag?.key !== u.key) return;
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
                  onTrim(u, drag.seconds);
                  setDrag(null);
                }}
                onPointerCancel={() => setDrag(null)}
                onKeyDown={(e) => {
                  const step = e.key === 'ArrowRight' ? 0.1 : e.key === 'ArrowLeft' ? -0.1 : 0;
                  if (!step) return;
                  e.preventDefault();
                  onTrim(u, Math.max(MIN_TRIM_SECONDS, Math.min(u.slot, Math.round((handleAt + step) * 10) / 10)));
                }}
              />
            )}
          </React.Fragment>
        );
      })}
      {card && cardUnit && cardStop && (
        <PauseCard
          stop={cardStop}
          anchor={card}
          onPick={(choice) => choosePause(cardUnit, cardStop, choice)}
          onClose={closeCard}
          onPointed={(on) => (on ? window.clearTimeout(cardTimer.current) : later(CARD_OUT_MS, () => setCard(null)))}
        />
      )}
      {/* Snapped while dragging: the original's word, or Sync's own place, it landed on */}
      {guide !== null && placeDrag && (
        <span aria-hidden="true" className="absolute z-20 top-0 bottom-0 w-px bg-amber-200 pointer-events-none" style={{ left: `${pct(guide)}%` }} />
      )}
    </>
  );
};

/** How a stretch sounds, in words. */
const RATE_WORDS = { natural: 'Natural', quick: 'A little quick', rushed: 'Rushed', slow: 'Slow, it drags' } as const;
/**
 * The fit row's ⋯ button and its few actions, drawn on the page under the
 * button: the row clips what overflows it, so the menu can't live inside it.
 */
const LineFitMore: React.FC<{ items: { label: string; title: string; run: () => void }[] }> = ({ items }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ right: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!open) return setPlace(null);
    const r = ref.current?.getBoundingClientRect();
    if (r) setPlace({ right: Math.max(8, window.innerWidth - r.right), top: r.bottom + 6 });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !menuRef.current?.contains(t)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const close = () => setOpen(false);
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', key);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', key);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [open]);
  if (items.length === 0) return null;
  return (
    <>
      <button
        ref={ref}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="More"
        title={items.map((i) => i.label).join(' · ')}
        className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white cursor-default"
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>
      {open &&
        place &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{ position: 'fixed', right: place.right, top: place.top }}
            className="z-50 min-w-[10rem] rounded-lg border border-slate-700 bg-slate-900 p-1 text-[12px] shadow-xl shadow-black/50"
          >
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                title={item.title}
                onClick={() => {
                  setOpen(false);
                  item.run();
                }}
                className="w-full text-left px-2 py-1.5 rounded-md text-slate-200 hover:bg-slate-800 cursor-default whitespace-nowrap"
              >
                {item.label}
              </button>
            ))}
          </div>,
          document.body
        )}
    </>
  );
};

/**
 * The picked line in the player's play row, where the live caption was
 * (Mock A, 2026-11-29): its words (the original under them), one meter of how
 * long the dub likely runs against its room (the white tick is where the
 * original speaker stops; the numbers are on hover), one short status, a
 * speed pill only once the line is stretched, and what fixes it: Shorter or
 * Longer as an icon, Fit at the speed that fits, and ⋯ for Back to 1× and
 * Open line. Wordings, once asked for, open under the play row (LineFitWordings).
 */
export const LineFitRow: React.FC<{
  unit: SyncPreviewUnit;
  /** The line's original words, under its own. */
  source?: string;
  /** Which cues the line is, as the list numbers them ("8–10"). */
  cues?: string;
  fix: Omit<LineFixControlsProps, 'unit' | 'cps'> | null;
  onStretch: (unit: SyncPreviewUnit, rate: number) => void;
  onOpen?: (unit: SyncPreviewUnit) => void;
}> = ({ unit, source, cues, fix, onStretch, onOpen }) => {
  const hue = hueOf(unit.index);
  const rate = unit.rate ?? 1;
  const zone = rateZone(rate);
  const tone = RATE_TONE[zone];
  const stretched = Math.abs(rate - 1) >= 0.005;
  const over = unit.estimate - unit.slot;
  const words = Math.max(1, unit.text.trim().split(/\s+/).filter(Boolean).length);
  const overWords = Math.max(1, Math.round(over / Math.max(0.05, unit.estimate / words)));
  const round2 = (r: number) => Math.round(r * 100) / 100;
  // The speed it would fit its room at, or fill the original's speech at when it ends early.
  const fitRate = unit.slot > 0 ? round2(rate * (unit.estimate / unit.slot)) : null;
  const fillRate = unit.spoken > 0 ? round2(rate * (unit.estimate / unit.spoken)) : null;
  const speedFix =
    (unit.status === 'long' || unit.status === 'tight') && fitRate && fitRate > rate + 0.005 && fitRate <= MAX_LINE_RATE
      ? fitRate
      : unit.status === 'short' && fillRate && fillRate < rate - 0.005 && fillRate >= MIN_LINE_RATE
        ? fillRate
        : null;
  const wording = unit.status === 'long' || unit.status === 'tight' || zone === 'rushed' ? 'shorter' : unit.status === 'short' || zone === 'slow' ? 'longer' : null;
  const started = fix && fix.state.kind !== 'idle';
  // The meter: the room, the dub as far as it runs (red past the room) and where the speaker stops.
  const scale = Math.max(unit.slot, unit.estimate, unit.spoken) * 1.04 || 1;
  const at = (s: number) => `${(Math.max(0, s) / scale) * 100}%`;
  const fill = Math.min(unit.estimate, unit.slot);
  // One short status; the rest of what it means is on hover.
  const [status, statusTone, detail] =
    unit.status === 'long'
      ? [`${over.toFixed(1)} s too long`, 'text-rose-300', `About ${overWords} word${overWords === 1 ? '' : 's'} over`]
      : unit.status === 'tight'
        ? [
            over > 0 ? `Tight · ${over.toFixed(1)} s over` : 'Tight',
            'text-amber-300',
            `Fills ${Math.round((unit.estimate / Math.max(0.01, unit.slot)) * 100)}% of its room${over > 0 ? `, ${over.toFixed(1)} s over` : `, ${(-over).toFixed(1)} s to spare`}`,
          ]
        : unit.status === 'short'
          ? [`Ends ${unit.underflow.toFixed(1)} s early`, 'text-sky-300', `Ends ${unit.underflow.toFixed(1)} s before the original speaker stops`]
          : ['Fits', 'text-emerald-300', `${Math.max(0, -over).toFixed(1)} s to spare`];
  const btn = 'h-7 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 text-[12px] text-slate-200 hover:bg-slate-800 whitespace-nowrap cursor-default';
  const WordingIcon = wording === 'shorter' ? ChevronsRightLeft : ChevronsLeftRight;
  const more = [
    ...(stretched ? [{ label: 'Back to 1×', title: 'Read it at its own speed again', run: () => onStretch(unit, 1) }] : []),
    ...(onOpen ? [{ label: 'Open line', title: 'Open its last cue in the list, ready to type', run: () => onOpen(unit) }] : []),
  ];
  // One fixed height and fixed columns: moving from a short line to a long
  // one, or from one that fits to one with fixes, never moves the page. The
  // words get two lines' room, the original one; the status and the fixes
  // have columns of their own, so the words keep the same width whatever shows.
  return (
    <div className="min-w-0 flex-1 grid grid-cols-[auto_minmax(0,1fr)_8rem_11.5rem_9.5rem] items-center gap-x-3 h-[58px] overflow-hidden">
      <div className="flex items-center gap-2 text-[11.5px] text-slate-500 whitespace-nowrap" title={cues ? `Line ${unit.index + 1}: cues ${cues}` : undefined}>
        <span className="w-2.5 h-2.5 rounded-full" style={{ background: hue }} />
        <span className="font-mono font-semibold" style={{ color: hue }}>
          Line {unit.index + 1}
        </span>
      </div>
      <span className="min-w-0 h-full flex flex-col justify-center">
        <span className="block text-[14px] leading-5 max-h-10 text-slate-100 line-clamp-2" lang="und" title={unit.text}>
          {unit.text}
        </span>
        {source && (
          <span className="block text-[11.5px] leading-4 text-slate-400 truncate" title={source}>
            {source}
          </span>
        )}
      </span>
      <div
        className="min-w-0 py-2"
        title={`Dub ${unit.real ? `${unit.estimate.toFixed(1)} s (as the voice read it)` : `about ${unit.estimate.toFixed(1)} s (a guess from the text)`} · room ${unit.slot.toFixed(1)} s · the original speaker talks ${unit.spoken.toFixed(1)} s (white tick)`}
      >
        <div className="relative h-2.5 rounded-full bg-slate-800 border border-slate-700">
          <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: at(fill), background: hue, opacity: 0.85 }} />
          {over > 0 && (
            <span className={`absolute inset-y-0 rounded-r-full ${unit.status === 'long' ? 'bg-rose-400' : 'bg-amber-300'}`} style={{ left: at(unit.slot), width: at(over) }} />
          )}
          <span className="absolute -top-1 -bottom-1 w-px bg-white/80" style={{ left: at(unit.spoken) }} />
          <span className="absolute -top-1.5 -bottom-1.5 w-0.5 -ml-px rounded-full bg-slate-300" style={{ left: at(unit.slot) }} />
        </div>
      </div>
      <div className="min-w-0 flex items-center gap-2 text-[12.5px] whitespace-nowrap">
        <b className={`min-w-0 truncate font-semibold ${statusTone}`} title={detail}>
          {status}
        </b>
        {stretched && (
          <span
            className="shrink-0 rounded-full border px-1.5 text-[11px] font-mono tabular-nums"
            style={{ color: tone ?? '#e2e8f0', borderColor: withAlpha(tone ?? '#94a3b8', 0.4) }}
            title={`Read at ${rate.toFixed(2)}×: ${RATE_WORDS[zone].toLowerCase()}`}
          >
            {rate.toFixed(2)}×
          </span>
        )}
      </div>
      <div className="flex flex-nowrap items-center justify-end gap-1.5">
        {!started && wording && fix && (
          <button
            type="button"
            onClick={() => fix.onSuggest(wording)}
            className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800 hover:text-white cursor-default"
            aria-label={wording === 'shorter' ? 'Shorter' : 'Longer'}
            title={wording === 'shorter' ? 'Shorter wording: fewer words, same meaning' : 'Longer wording: fuller, same meaning'}
          >
            <WordingIcon className="w-4 h-4 shrink-0" />
          </button>
        )}
        {speedFix && (
          <button
            type="button"
            onClick={() => onStretch(unit, speedFix)}
            className={btn}
            title={`Read it at ${speedFix.toFixed(2)}× (pitch kept) so it ${unit.status === 'short' ? 'fills the original speech' : 'fits its room'}: ${RATE_WORDS[rateZone(speedFix)].toLowerCase()}`}
          >
            <span style={{ color: RATE_TONE[rateZone(speedFix)] ?? undefined }}>Fit {speedFix.toFixed(2)}×</span>
          </button>
        )}
        <LineFitMore items={more} />
      </div>
    </div>
  );
};

/** The picked line's wordings, once asked for: under the play row, across the player. Nothing until then. */
export const LineFitWordings: React.FC<{
  unit: SyncPreviewUnit | null;
  cps: number;
  fix: Omit<LineFixControlsProps, 'unit' | 'cps'> | null;
}> = ({ unit, cps, fix }) => {
  if (!unit || !fix || fix.state.kind === 'idle') return null;
  const hue = hueOf(unit.index);
  return (
    <div className="mx-3.5 mb-2.5 rounded-xl border px-3 py-2" style={{ borderColor: withAlpha(hue, 0.35), background: withAlpha(hue, 0.05) }}>
      <LineFixControls unit={unit} cps={cps} {...fix} />
    </div>
  );
};

/** Seconds with their sign, for how far a part was moved. */
const signedSeconds = (d: number) => `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(1)} s`;

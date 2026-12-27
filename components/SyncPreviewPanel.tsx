import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronsLeftRight, ChevronsRightLeft, Equal, Loader2, MoreHorizontal, Pencil, RotateCcw, X, type LucideIcon } from 'lucide-react';
import { blendOf, hueOf, tintOf, withAlpha } from './lineColors';
import { FIT_TEXT_MIN_WIDTH_PX, FitText } from './FitText';
import { LANE_ROWS, WORDS_PX_PER_SECOND, WORD_CLASS, WordMark, useLaneWidth, wordKey, type LaneView } from './review/LineColumns';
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
import { LINE_GAP_SECONDS, MAX_LINE_RATE, MIN_LINE_RATE, PART_GAP_SECONDS, PAUSE_MARK, estimatedWords, lanePartsOf, letterCount, lineTimeAt, partEnd, partPiecesOf, partRoomEnd, rateZone, roomEnd, sourceChunksOf, type LinePart } from '../services/linePlaces';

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
/** How a line is likely to fit, as the colour of its Expert range. */
const STATUS_HEX: Record<SyncPreviewUnit['status'], string> = { fits: '#34d399', tight: '#fcd34d', long: '#fbbf24', short: '#38bdf8' };
const LANE_VIEWS: LaneView[] = ['wave', 'blocks', 'bars'];

export { estimatedWords };

/** What a dub line's part says: the whole line, or a cut line's own words. */
const partText = (u: SyncPreviewUnit, p: LinePart, parts: number) =>
  parts > 1
    ? estimatedWords(u)
        .slice(p.first, p.last + 1)
        .map((w) => w.text)
        .join(' ')
    : u.text;

/** A steady pseudo-random 0..1, so a line's wave keeps its shape from one render to the next. */
const wobble = (i: number, j: number) => {
  const x = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** A cut's colour on the dub lane: at the original's pause, at a mark the voice pauses at, or where it runs on. */
const CUT_TONES = {
  pause: { line: 'bg-cyan-300', top: 'border-t-cyan-300', bottom: 'border-b-cyan-300' },
  stop: { line: 'bg-slate-200', top: 'border-t-slate-200', bottom: 'border-b-slate-200' },
  runOn: { line: 'bg-amber-300', top: 'border-t-amber-300', bottom: 'border-b-amber-300' },
  guess: { line: 'bg-fuchsia-300', top: 'border-t-fuchsia-300', bottom: 'border-b-fuchsia-300' },
};
/** How a cut at the original's pause that isn't made shows on the dub lane, and what double-clicking it does. */
const PAUSE_MARK_LOOK: Record<'maybe' | 'later' | 'skipped', { tick: string; title: (seconds: number) => string }> = {
  maybe: {
    tick: 'border-amber-300/80',
    title: (s) => `The original pauses here (${s.toFixed(1)} s), but there is no comma or full stop: Sync cuts only if the voice pauses itself\nDouble-click to leave it out`,
  },
  later: {
    tick: 'border-slate-400/80',
    title: (s) => `The original pauses here (${s.toFixed(1)} s), but cut here the line would run later into the next one, so it stays whole\nDouble-click to leave it out`,
  },
  skipped: {
    tick: 'border-slate-500',
    title: (s) => `A cut at the original's pause (${s.toFixed(1)} s), turned off\nDouble-click to cut here again`,
  },
};
/** Wave bars sit about this many pixels apart: thick, round and few, so a guess isn't taken for a recording. */
const BAR_PX = 4.6;
/**
 * The closest the estimated Wave's bars come, in seconds (about 4 ms). The
 * timelines zoom in to single samples now, and every line's bars are built
 * at once: a bar per pixel there would be millions of them.
 */
const MIN_BAR_STEP = 2 ** -8;
/**
 * Seconds between two Wave bars at this zoom, in half powers of two (a zoom
 * step), so the bars stay about BAR_PX apart and dragging the window's edge
 * doesn't draw them again at every pixel.
 */
const barStepAt = (pxPerSecond: number) => (pxPerSecond > 0 ? Math.max(MIN_BAR_STEP, 2 ** (Math.round(2 * Math.log2(BAR_PX / pxPerSecond)) / 2)) : 0.05);
/**
 * A line's Wave: round bars hanging from the line the original's wave stands
 * on, a swell per estimated word, none in its pauses, in a 1000 × 100 box.
 * Drawn as one path of vertical strokes, so the bars keep their width however
 * the box is stretched.
 */
const wavePath = (words: { start: number; end: number }[], length: number, step: number) => {
  if (!words.length || length <= 0 || step <= 0) return '';
  const x = (t: number) => ((t / length) * 1000).toFixed(1);
  let d = '';
  words.forEach((w, i) => {
    const span = w.end - w.start;
    if (span <= 0) return;
    const n = Math.max(1, Math.floor(span / step));
    const peak = 0.65 + 0.35 * wobble(i, 1);
    for (let k = 0; k < n; k++) {
      const p = (k + 0.5) / n;
      const h = Math.max(1, 90 * peak * Math.sin(Math.PI * p) ** 0.7 * (0.8 + 0.2 * wobble(i * 31 + k, 7)));
      d += `M${x(w.start + span * p)},5V${(5 + h).toFixed(1)}`;
    }
  });
  return d;
};

/** Where the dub's lips close: ▲ under the line. */
const LipMark: React.FC<{ left: string }> = ({ left }) => (
  <span
    aria-hidden="true"
    className="absolute z-10 bottom-0 w-0 h-0 -ml-[4px] pointer-events-none border-x-[4px] border-x-transparent border-b-[6px] border-b-amber-300"
    style={{ left }}
  />
);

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
        <div role="status" className="mt-2 flex flex-wrap items-center gap-2 min-h-7 text-xs text-slate-300">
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
                        {option.backTranslation && (
                          <span className="block mt-0.5 text-[11.5px] text-slate-500 leading-snug" title="This wording translated back into English, without the original line in view">
                            Says: {option.backTranslation}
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
          </label>
          {state.suggested && state.issues && <MeaningWarning issues={state.issues} />}
          {state.suggested && state.options?.find((o) => o.text === state.text)?.checking && (
            <p role="status" className="mb-1 flex items-center gap-1.5 text-[11.5px] text-slate-500 leading-snug">
              <Loader2 className="w-3 h-3 animate-spin" /> Checking the meaning against the original…
            </p>
          )}
          {state.suggested && (!state.options || state.options.length < 2) && state.options?.find((o) => o.text === state.text)?.backTranslation && (
            <p className="mb-1 text-[11.5px] text-slate-500 leading-snug" title="This wording translated back into English, without the original line in view">
              Says: {state.options.find((o) => o.text === state.text)?.backTranslation}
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

/**
 * How the lanes draw their lines, remembered across sessions: Bars until
 * another is picked. Its own key since 2026-11-26, so everyone starts on Bars
 * once (the pauses split the original and the dub there); before, Wave under
 * PREVIEW_VIEW_KEY.
 */
const LANE_VIEW_KEY = 'dhvani.laneView.v2';
export const useLaneView = () => {
  const [view, setView] = useState<LaneView>(() => {
    try {
      const saved = localStorage.getItem(LANE_VIEW_KEY);
      return LANE_VIEWS.find((v) => v === saved) ?? 'bars';
    } catch {
      return 'bars';
    }
  });
  const change = (next: LaneView) => {
    setView(next);
    try {
      localStorage.setItem(LANE_VIEW_KEY, next);
    } catch {
      /* Storage off: the view lasts until the app closes. */
    }
  };
  return [view, change] as const;
};

/** How Review's lanes draw the lines, the original's above and the dub's below. */
export const LaneViewSwitch: React.FC<{ view: LaneView; onChange: (view: LaneView) => void }> = ({ view, onChange }) => {
  const shown = view;
  return (
  <div role="group" aria-label="Lane view" className="flex bg-slate-950 border border-edge rounded-xl p-0.5 gap-0.5">
    {[
      { id: 'wave' as const, label: 'Wave', hint: "The original's voice stands on a line, the dub hangs under it: a swell for each word, none where the voice is likely to pause. The dub is a guess from the text; nothing is voiced yet." },
      { id: 'blocks' as const, label: 'Blocks', hint: "Both scripts to read, and between them a small mark for the time each word takes: the original's above, the dub's (a guess) below. Point at a word to see its mark." },
      { id: 'bars' as const, label: 'Bars', hint: "The original's wave, its words under it, and the dub's words in a bar as long as they are likely to take." },
    ].map((v) => (
      <button
        key={v.id}
        type="button"
        title={v.hint}
        aria-pressed={shown === v.id}
        onClick={() => onChange(v.id)}
        className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-default ${shown === v.id ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}
      >
        {v.label}
      </button>
    ))}
  </div>
  );
};

/** A gap between the original's words this long is a pause (server/lib/sourcePauses.js). */
const SOURCE_PAUSE_SECONDS = 0.15;

/**
 * A line's pauses: a cyan tick on top where the original speaker pauses (from
 * the cues' word timings), an amber one below where the dub has a mark the
 * original talks straight through, which Match source pauses cuts. An Expert
 * line places the dub's mark at its word; a Quick one at its share of the
 * line's characters. Lines without word timings show none.
 */
const LinePauseTicks: React.FC<{ unit: SyncPreviewUnit; pct: (t: number) => number; segments: AudioSegment[] }> = ({ unit, pct, segments }) => {
  const ids = new Set(unit.cueIds.map(String));
  const words = segments
    .filter((seg) => ids.has(String(seg.id)))
    .flatMap((seg) => seg.words || [])
    .filter((w) => /[\p{L}\p{N}]/u.test(String(w.text ?? '')) && Number.isFinite(w.start) && Number.isFinite(w.end))
    .sort((a, b) => a.start - b.start);
  const source = words.slice(1).flatMap((w, i) => (w.start - words[i].end >= SOURCE_PAUSE_SECONDS ? [(words[i].end + w.start) / 2] : []));
  const bare = (t: string) => t.replace(/[^\p{L}\p{N}\p{M}]/gu, '');
  const dub = (unit.unpausedMarks || []).flatMap(({ after, mark }) => {
    // On the dub's clock: where the line, or its part, was placed.
    if (unit.expert) {
      const word = unit.expert.words.find((w) => bare(w.text) === bare(after));
      return word ? [lineTimeAt(unit, word.end)] : [];
    }
    const at = unit.text.indexOf(`${after}${mark}`);
    return at >= 0 && unit.text.length > 0 ? [lineTimeAt(unit, unit.estimate * ((at + after.length) / unit.text.length))] : [];
  });
  return (
    <>
      {source.map((t, n) => (
        <span key={`s${n}`} aria-hidden="true" title="The original pauses here" className="absolute top-0 w-0 h-0 -ml-[4px] border-x-[4px] border-x-transparent border-t-[6px] border-t-cyan-300 pointer-events-none" style={{ left: `${pct(t)}%` }} />
      ))}
      {dub.map((t, n) => (
        <span key={`d${n}`} aria-hidden="true" title="The dub may pause here, where the original runs straight on; Sync cuts it" className="absolute bottom-0 w-0 h-0 -ml-[4px] border-x-[4px] border-x-transparent border-b-[7px] border-b-amber-400 pointer-events-none" style={{ left: `${pct(t)}%` }} />
      ))}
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
          className="flex-1 min-h-0 w-full resize-none overflow-y-auto bg-transparent px-1.5 pt-0.5 leading-[1.15] text-slate-50 focus:outline-none"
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

/** Zoomed out past this, a dub lane leaves out the lips' marks, which would crowd its lines. Review draws 2.5 views at once (ReviewWaveformPlayer's BUFFER_PAD), so this is 20 s on view there. */
const LIP_MARK_SECONDS = 50;
/** Zoomed out past this, a pause row says to zoom in instead of crowding its ticks (30 s on view in Review, which draws 2.5 views). */
const PAUSE_ROW_SECONDS = 75;

/**
 * The pause row of a track view, on the dub lane's clock: every line's pauses
 * (LinePauseTicks) in a row of their own, so they never cover a line.
 */
export const PauseTicksLane: React.FC<{ units: SyncPreviewUnit[]; segments: AudioSegment[]; windowStart: number; windowSeconds: number }> = ({ units, segments, windowStart, windowSeconds }) => {
  if (windowSeconds > PAUSE_ROW_SECONDS)
    return <span className="absolute left-2 inset-y-0 flex items-center text-[10.5px] text-slate-500 pointer-events-none">Zoom in to see each pause</span>;
  const pct = (t: number) => ((t - windowStart) / windowSeconds) * 100;
  return (
    <>
      {units
        .filter((u) => Math.max(u.srcEnd, u.srcStart + u.estimate) >= windowStart && u.srcStart <= windowStart + windowSeconds)
        .map((u) => (
          <LinePauseTicks key={u.key} unit={u} pct={pct} segments={segments} />
        ))}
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
/** Pointed this close to a pause in the dub, in pixels, a cut goes there. */
const PAUSE_CUT_PX = 16;
/** Pointed this close to the gap between two words, in pixels, the knife is out: a click cuts there. */
const KNIFE_PX = 9;
/** The Mark pauses button's side, in pixels. */
const PAUSE_BUTTON_PX = 22;
const PauseMarkIcon = () => (
  <svg viewBox="0 0 12 12" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <path d="M4 2v8M8 2v8" />
  </svg>
);
/** Nothing of the played layer shows until the player says how far it is. The same object every time, so a render never undoes the player's. */
const PLAYED_LANE: React.CSSProperties = { clipPath: 'inset(0 100% 0 0)' };
/** The knife's colour: cyan where the original speaker pauses, else amber. */
const KNIFE_TONE = { pause: '#67e8f9', word: '#fcd34d' } as const;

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
/** Where the pointer would cut a line: the gap, its part, and whether a click cuts there (the knife is out). */
interface CutPick extends CutGap {
  key: string;
  part: number;
  armed: boolean;
}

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
 * and `setDrag` hold a trim in progress, so the caller can spell it out. Pauses
 * have a row of their own (PauseTicksLane).
 *
 * Given onPlace and onCut, a line can be placed by hand (services/linePlaces.ts):
 * dragged to where its first word should be heard, snapping to the original's
 * words and stopping at the lines either side; cut with S between the two words
 * nearest the pointer (at a pause when one is close) into parts placed on their
 * own; joined again with a double-click on the cut; put back where Sync puts it
 * with Backspace. A placed part shows a flag, and a dashed outline where Sync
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
  /** What a line's clip holds: its words (Bars), a wave of them (Wave), or its words with a mark each for their time (Blocks). */
  look?: LaneView;
  drag?: { key: string; seconds: number } | null;
  setDrag?: (drag: { key: string; seconds: number } | null) => void;
  onDragStart?: () => void;
  /** Puts the part of a line after `letters` letters (LinePart.letters) where its first word is heard, or back where Sync puts it with null. */
  onPlace?: (unit: SyncPreviewUnit, letters: number, start: number | null) => void;
  /** Cuts a line after `letters` letters, or joins it there again. */
  onCut?: (unit: SyncPreviewUnit, letters: number, on: boolean) => void;
  /** Turns a cut at the original's pause (SyncPreviewUnit.pauseMarks) off, or back on, by its letters. */
  onSkipPause?: (unit: SyncPreviewUnit, letters: number, skip: boolean) => void;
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
   * line (else only on the picked one), and its marks (cuts, pauses, flags,
   * the likely range of a read). With `pauses` off the lines are told apart by
   * their colour alone.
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
   * Where the rest of a line would go if it were cut after `letters` letters:
   * the new part's first and last word on the timeline, drawn as an outline
   * while the knife is out.
   */
  cutGhost?: (unit: SyncPreviewUnit, letters: number) => { start: number; end: number } | null;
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
}> = ({
  units,
  windowStart,
  windowSeconds: WINDOW_SECONDS,
  selectedKey,
  currentKey,
  onSelect,
  onTrim,
  look = 'bars',
  drag = null,
  setDrag,
  onDragStart,
  onPlace,
  onCut,
  onSkipPause,
  placeDrag = null,
  setPlaceDrag,
  snapTimes = [],
  onStretch,
  stretchDraft = null,
  setStretchDraft,
  layers = { fit: true },
  rateMarks = 'always',
  onEditLine,
  cutGhost,
  segments,
  onMarkPauses,
  marking,
  unmarkable,
}) => {
  /** The line whose words are being typed in its bar, and what they are so far. */
  const [editing, setEditing] = useState<{ key: string; text: string } | null>(null);
  const editable = Boolean(onEditLine) && look === 'bars';
  /** Colour alone: no cut notches, pause ticks, flags or read ranges, until the Pauses layer is on. */
  const quiet = layers.pauses === false;
  /** A line's speed is marked on it: stretched (On line), or being stretched now. */
  const marksRate = (u: SyncPreviewUnit) => stretchDraft?.key === u.key || (rateMarks === 'always' && Math.abs((u.rate ?? 1) - 1) >= 0.005);
  const pct = (t: number) => ((t - windowStart) / WINDOW_SECONDS) * 100;
  // Wave spaces its bars, Blocks its marks, and Bars the Mark pauses button in pixels, so the lane's width is needed.
  const [probe, laneWidth] = useLaneWidth();
  const pxPerSecond = WINDOW_SECONDS > 0 ? laneWidth / WINDOW_SECONDS : 0;
  const barStep = barStepAt(pxPerSecond);
  /** A Wave bar's thickness: a little over half of what they are apart. */
  const barWidth = Math.min(3, Math.max(1, barStep * pxPerSecond * 0.56));
  const { clip } = LANE_ROWS[look];
  /** Zoomed in enough to write the words, and in Blocks to give each its own mark. */
  const readable = pxPerSecond >= WORDS_PX_PER_SECOND;
  const wordMarks = look === 'blocks' && readable;
  // Each line's estimated words, and its wave, worked out once per set of lines (and per bar spacing).
  // Bars need the words too: a cut line's part writes only its own in its bar.
  const shapes = useMemo(
    () =>
      new Map(
        units.map((u) => {
          const words = estimatedWords(u);
          return [u.key, { words, path: look === 'wave' ? wavePath(words, u.estimate, barStep) : '' }] as const;
        })
      ),
    [units, look, barStep]
  );
  const end = windowStart + WINDOW_SECONDS * 2;
  const partsOf = useMemo(() => new Map(units.map((u) => [u.key, lanePartsOf(u)])), [units]);
  // Bars and Blocks: each line's marks of the original's pauses it reads on through, and how many pauses it has no mark for.
  const splitsOf = useMemo(() => {
    if (look === 'wave' || !segments?.length) return null;
    const byId = new Map(segments.map((seg) => [String(seg.id), seg]));
    return new Map(
      units.map((u) => {
        const cues = u.cueIds.map((id) => byId.get(String(id))).filter((seg): seg is AudioSegment => Boolean(seg));
        const pauses = sourceChunksOf(u, cues).flatMap((c) => (c.after ? [c.after] : []));
        return [u.key, { read: pauses.flatMap((a) => (a.meet === 'read' && a.letters !== null ? [a.letters] : [])), unmarked: pauses.filter((a) => a.meet === 'none').length }];
      })
    );
  }, [look, segments, units]);
  /** Each cue's number in the list, for a line's tooltip. */
  const cueNumbers = useMemo(() => new Map(segments?.map((seg, i) => [String(seg.id), i + 1])), [segments]);
  const lastEnd = (u: SyncPreviewUnit) => {
    const parts = partsOf.get(u.key) ?? lanePartsOf(u);
    return partEnd(parts[parts.length - 1]);
  };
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
   * Where part `p` would be cut with the pointer at `clientX`: between the two
   * words nearest it, or at a pause close by unless the pointer is right on a
   * gap. Armed (the knife is out, a click cuts) only that close to the gap.
   */
  const cutAt = (u: SyncPreviewUnit, p: LinePart, clientX: number, lane: Element): CutPick | null => {
    if (p.last <= p.first) return null;
    const r = lane.getBoundingClientRect();
    const pxs = r.width / Math.max(0.001, WINDOW_SECONDS);
    const x = clientX - r.left;
    let best: { gap: CutGap; d: number } | null = null;
    let pause: { gap: CutGap; d: number } | null = null;
    for (const gap of gapsOf(u, p)) {
      const d = Math.abs((gap.t - windowStart) * pxs - x);
      if (!best || d < best.d) best = { gap, d };
      if ((gap.punct || gap.srcPause !== null) && d < PAUSE_CUT_PX && (!pause || d < pause.d)) pause = { gap, d };
    }
    const pick = pause && best && best.d > KNIFE_PX / 2 ? pause : best;
    if (!pick) return null;
    return { ...pick.gap, key: u.key, part: p.index, armed: pick.d <= KNIFE_PX };
  };

  /** A press on a part: dragged past a few pixels it moves; let go where it was, it was a click. */
  const press = useRef<{ key: string; part: number; letters: number; x0: number; grab: number; moved: boolean; start: number | null } | null>(null);
  const clickHandled = useRef(false);
  const [guide, setGuide] = useState<number | null>(null);
  /** The part under the pointer, for S and Backspace, and where S would cut it. */
  const hover = useRef<{ key: string; part: number; clientX: number; lane: Element } | null>(null);
  const [cutPreview, setCutPreview] = useState<CutPick | null>(null);
  /** When the last click cut a line: the double-click it makes doesn't zoom or edit too. */
  const lastCut = useRef(0);
  const knifeOut = cutPreview?.armed && !placeDrag && !stretchDraft ? cutPreview : null;
  const knifeTone = knifeOut ? (knifeOut.srcPause !== null ? KNIFE_TONE.pause : KNIFE_TONE.word) : KNIFE_TONE.word;
  // Where the rest of the line goes if cut where the knife is: worked out once per gap.
  const ghostUnit = knifeOut ? units.find((x) => x.key === knifeOut.key) : undefined;
  const ghost = useMemo(
    () => (knifeOut && ghostUnit && cutGhost ? cutGhost(ghostUnit, knifeOut.letters) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [knifeOut?.key, knifeOut?.letters, ghostUnit, cutGhost]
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
      const at = hovered();
      if (!at) return;
      // Over a dub line these keys are the line's: they don't reach Review's own S (split a cue at the playhead).
      // By the key's place too, so S still cuts with a Bangla or Hindi keyboard on.
      if (onCut && (e.key.toLowerCase() === 's' || e.code === 'KeyS')) {
        const cut = cutAt(at.u, at.p, at.h.clientX, at.h.lane);
        if (!cut) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        onCut(at.u, cut.letters, true);
        lastCut.current = Date.now();
        setCutPreview(null);
      } else if (onPlace && (e.key === 'Backspace' || e.key === 'Delete') && at.p.placed) {
        e.preventDefault();
        e.stopImmediatePropagation();
        onPlace(at.u, at.p.letters, null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  /** Words `from` to `to` of a line, the two either side of the knife underlined when it is out; in Blocks each lights with its mark. */
  const wordsOf = (u: SyncPreviewUnit, p: LinePart, from: number, to: number, knife: CutPick | null) => {
    const words = shapes.get(u.key)?.words ?? [];
    return words.slice(from, to + 1).map((w, n) => {
      const k = from + n;
      const beside = knife && (k === knife.k || k === knife.k + 1);
      return (
        <React.Fragment key={k}>
          {n > 0 &&
            (knife && k - 1 === knife.k ? (
              <span className="font-semibold" style={{ color: knifeTone }}>
                {' '}┊{' '}
              </span>
            ) : (
              ' '
            ))}
          <span
            {...(wordMarks && {
              'data-word': wordKey(u.key, 'dub', k),
              'data-from': p.start + w.start - p.from,
              'data-to': p.start + w.end - p.from,
              className: `${WORD_CLASS} pointer-events-auto`,
            })}
            style={beside ? { textDecoration: `underline 2px ${knifeTone}`, textUnderlineOffset: '3px' } : undefined}
          >
            {w.text}
          </span>
        </React.Fragment>
      );
    });
  };
  /** A line's estimated wave, each part's where the part is: dim on its clip, bright on the played layer over it. */
  const waveOf = (u: SyncPreviewUnit, p: LinePart, parts: number, color: string) => {
    const shape = shapes.get(u.key);
    const length = p.to - p.from;
    const path =
      parts > 1
        ? wavePath((shape?.words ?? []).slice(p.first, p.last + 1).map((w) => ({ start: w.start - p.from, end: w.end - p.from })), length, barStep)
        : shape?.path;
    return path ? (
      <svg aria-hidden="true" className="absolute inset-x-0 top-0.5 w-full pointer-events-none" style={{ height: clip.height - 7 }} viewBox="0 0 1000 100" preserveAspectRatio="none">
        <path d={path} fill="none" stroke={color} strokeWidth={barWidth} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
    ) : null;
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
      {visible.map((u, at) => {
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
        const cues = u.cueIds.flatMap((id) => cueNumbers.get(String(id)) ?? []);
        const title = `Line ${u.index + 1}${cues.length ? ` · cue ${cues[0]}${cues.length > 1 ? `–${cues[cues.length - 1]}` : ''}` : ''}\n${u.text}\nAbout ${u.estimate.toFixed(1)} s${readNote(u)}${
          u.expert ? ` (${u.expert.low.toFixed(1)} to ${u.expert.high.toFixed(1)} s, ${u.expert.syllables} syllables)` : ''
        } · slot ${u.slot.toFixed(1)} s${over > 0 ? ` · +${over.toFixed(1)} s` : ''}${
          u.wantSeconds !== undefined ? ` · your trim ${u.wantSeconds.toFixed(1)} s` : ''
        }${onSelect ? '\nClick to pick this line' : ''}${onPlace ? ' · drag to move it' : ''}${onCut ? '\nPoint between two words: where the knife shows, a click (or S) cuts it there' : ''}`;
        // Its fit is drawn with the Fit layer on, and always on the line picked or being stretched.
        const showFit = layers.fit || selected || stretchDraft?.key === u.key;
        /** Seconds clear after its dub, before the next line's: room for the Mark pauses button beside it. */
        const clear = (visible[at + 1] ? (partsOf.get(visible[at + 1].key)?.[0].start ?? Infinity) : Infinity) - finish;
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
              /** The knife is out over this part: a click cuts where it shows. */
              const knifeHere = knifeOut?.key === u.key && knifeOut.part === p.index ? knifeOut : null;
              // The part in pieces where the original pauses and it reads on (whole while the knife is out, to show its words).
              const split = splitsOf?.get(u.key);
              const pieces =
                look === 'wave' || length <= 0
                  ? []
                  : split?.read.length && !knifeHere
                    ? partPiecesOf(u, p, split.read)
                    : [{ from: 0, to: length, text: partText(u, p, parts.length), first: p.first, last: p.last }];
              const unmarked = look === 'bars' && readable && p.index === parts.length - 1 ? split?.unmarked ?? 0 : 0;
              /** The Mark pauses button stands beside the clip; with no room there, inside its end, and the words keep clear of it. */
              const beside = clear * pxPerSecond >= PAUSE_BUTTON_PX + 8;
              const pick =
                onSelect || onCut
                  ? (e: React.MouseEvent) => {
                      e.stopPropagation();
                      if (clickHandled.current) {
                        clickHandled.current = false;
                        return;
                      }
                      if (knifeHere && onCut) {
                        onCut(u, knifeHere.letters, true);
                        lastCut.current = Date.now();
                        setCutPreview(null);
                        return;
                      }
                      onSelect?.(u);
                    }
                  : undefined;
              return (
                <React.Fragment key={`${u.key}-${p.index}`}>
                  {/* Where Sync would put a placed part: while dragging, on the picked line, or with the Pauses layer */}
                  {(dragging || (p.placed && (selected || !quiet))) && (
                    <span
                      aria-hidden="true"
                      className="absolute rounded-md border border-dashed pointer-events-none"
                      style={{ ...clip, left: `${pct(p.auto)}%`, width: `${Math.max(0.3, pct(p.auto + length) - pct(p.auto))}%`, borderColor: withAlpha(hue, 0.6) }}
                    />
                  )}
                  <span
                    data-dub-line={u.key}
                    title={`${title}${p.placed ? `\nPlaced by you, ${signedSeconds(p.start - p.auto)} from where Sync puts it · Backspace puts it back` : ''}${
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
                      hover.current = { key: u.key, part: p.index, clientX: e.clientX, lane };
                      if (!onCut) return;
                      const next = cutAt(u, p, e.clientX, lane);
                      setCutPreview((was) =>
                        was && next && was.key === next.key && was.part === next.part && was.k === next.k && was.armed === next.armed && was.t === next.t ? was : next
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
                    onPointerLeave={() => {
                      if (press.current) return;
                      hover.current = null;
                      setCutPreview(null);
                    }}
                    className={`absolute overflow-hidden touch-none cursor-default ${look === 'bars' ? 'rounded-[7px]' : 'rounded-[3px_3px_7px_7px]'}`}
                    style={{
                      ...clip,
                      left: `${pct(p.start)}%`,
                      width: `${Math.max(0.1, width)}%`,
                      background: blendOf(hue, '#18191c', 0.27),
                      boxShadow: selected && u.key !== currentKey ? SELECTED_RING : undefined,
                    }}
                  >
                    {look === 'wave' && waveOf(u, p, parts.length, withAlpha(hue, 0.6))}
                    {/* Blocks: a mark for the time each word is likely to take, under the original's */}
                    {look === 'blocks' &&
                      length > 0 &&
                      (wordMarks
                        ? (shapes.get(u.key)?.words ?? []).slice(p.first, p.last + 1).map((w, n) => (
                            <WordMark
                              key={n}
                              left={`${((w.start - p.from) / length) * 100}%`}
                              width={`${((w.end - w.start) / length) * 100}%`}
                              top={4}
                              hue={hue}
                              word={wordKey(u.key, 'dub', p.first + n)}
                              from={p.start + w.start - p.from}
                              to={p.start + w.end - p.from}
                            />
                          ))
                        : pieces.map((piece, n) => (
                            <WordMark key={n} left={`${(piece.from / length) * 100}%`} width={`${((piece.to - piece.from) / length) * 100}%`} top={4} hue={hue} />
                          )))}
                    {/* Its words, broken between words, smaller only when they must be. Where the original pauses and the dub reads on, a piece per stretch of the original with a thin seam between. */}
                    {pieces.map((piece, n) => {
                      const wide = (piece.to - piece.from) * pxPerSecond;
                      const pad = wide < 40 ? 1 : wide < 60 ? 3 : 8;
                      const button = unmarked > 0 && !beside && n === pieces.length - 1 && wide >= PAUSE_BUTTON_PX * 2 ? PAUSE_BUTTON_PX : 0;
                      return (
                        <span key={n} className="absolute inset-y-0 pointer-events-none" style={{ left: `${(piece.from / length) * 100}%`, width: `${((piece.to - piece.from) / length) * 100}%` }}>
                          {n > 0 && readable && (
                            <span
                              aria-hidden="true"
                              className="absolute left-0 w-px bg-white/25"
                              style={{ top: look === 'blocks' ? 17 : 11, bottom: 11 }}
                            />
                          )}
                          {readable && wide >= FIT_TEXT_MIN_WIDTH_PX && (
                            <FitText
                              maxPx={14}
                              lineHeight={1.42}
                              className={`justify-center font-medium transition-colors duration-200 ${u.key === currentKey ? 'text-white' : 'text-slate-200'}`}
                              style={{ inset: look === 'blocks' ? '12px 0 1px' : '3px 0', padding: `0 ${pad + button}px 0 ${pad}px` }}
                              fitKey={`${piece.text}|${pad}|${button}|${wordMarks}|${knifeHere?.k ?? ''}`}
                            >
                              {wordMarks || knifeHere ? wordsOf(u, p, piece.first, piece.last, knifeHere) : piece.text}
                            </FitText>
                          )}
                        </span>
                      );
                    })}
                    {/* Placed by hand: a flag at its start, and while dragged how far it is from Sync's place */}
                    {p.placed && !dragging && !quiet && (
                      <span aria-hidden="true" className="absolute -top-px -left-px w-0 h-0 border-t-[7px] border-r-[7px] border-t-indigo-200 border-r-transparent pointer-events-none" />
                    )}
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
                  {/* A line with no mark for a pause of its original: the original is split there, the dub can't be. Mark pauses puts the marks in, its words as they are. */}
                  {unmarked > 0 && (beside || width * laneWidth >= PAUSE_BUTTON_PX * 200) && (
                    <span
                      className="absolute z-10 flex items-center"
                      style={{ ...clip, left: beside ? `calc(${pct(finish)}% + 5px)` : `calc(${pct(finish)}% - ${PAUSE_BUTTON_PX + 3}px)` }}
                    >
                      {onMarkPauses && !unmarkable?.has(u.key) ? (
                        <button
                          type="button"
                          aria-label="Mark pauses"
                          disabled={marking?.has(u.key)}
                          title={`Mark pauses\nThe original pauses ${unmarked === 1 ? 'once' : `${unmarked} times`} in this line, but the dub line has no mark for ${unmarked === 1 ? 'it' : 'them'}, so it isn't split there. Click to put the marks in; no word changes.`}
                          onPointerDown={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onMarkPauses(u);
                          }}
                          className="grid place-items-center rounded-md text-slate-400 cursor-default hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400"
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
                  {/* A cut: notches top and bottom, white at a pause, amber where the voice runs on, cyan at the original's pause */}
                  {p.index > 0 &&
                    !quiet &&
                    (() => {
                      const tone = p.guessed ? CUT_TONES.guess : p.byPause ? CUT_TONES.pause : p.atPause ? CUT_TONES.stop : CUT_TONES.runOn;
                      const mark = p.byPause ? u.pauseMarks?.find((m) => m.letters === p.letters) : undefined;
                      return (
                        <span
                          title={
                            p.guessed
                              ? `Cut at the original's pause${mark ? ` (${mark.seconds.toFixed(1)} s)` : ''}, placed by estimate: the line's word order has no exact place for it, so it is cut as far through the line as the speaker is through theirs. Listen to it\nDouble-click to leave the line uncut here · drag the part to place it yourself`
                              : p.byPause
                              ? `Cut at the original's pause${mark ? ` (${mark.seconds.toFixed(1)} s)` : ''}: this part starts where the speaker starts again\nDouble-click to leave the line uncut here · drag the part to place it yourself`
                              : `${p.atPause ? 'Cut at a pause' : "Cut where the voice doesn't pause: it may stop mid-sentence"}\nDouble-click to join the parts again`
                          }
                          className="absolute z-10 top-0 bottom-0 w-3 -ml-1.5 cursor-default"
                          style={{ left: `${pct((partEnd(parts[p.index - 1]) + p.start) / 2)}%` }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            if (p.byPause) onSkipPause?.(u, p.letters, true);
                            else onCut?.(u, p.letters, false);
                          }}
                        >
                          {/* A clear split through the wave, like a razor cut, with a solid line in it */}
                          <span className="absolute top-0 bottom-0 left-1/2 -ml-[2px] w-[4px] bg-slate-950" />
                          <span className={`absolute top-0 bottom-0 left-1/2 -ml-px w-[2px] ${tone.line}`} />
                          <span className={`absolute top-0 left-1/2 -ml-[5px] w-0 h-0 border-x-[5px] border-x-transparent border-t-[7px] ${tone.top}`} />
                          <span className={`absolute bottom-0 left-1/2 -ml-[5px] w-0 h-0 border-x-[5px] border-x-transparent border-b-[7px] ${tone.bottom}`} />
                        </span>
                      );
                    })()}
                </React.Fragment>
              );
            })}
            {/* The original's pauses the line isn't cut at: left to the voice, kept whole so it runs no later, or turned off */}
            {!quiet &&
              u.pauseMarks
              ?.filter((m) => m.state !== 'cut')
              .map((m) => {
                const markLook = PAUSE_MARK_LOOK[m.state as keyof typeof PAUSE_MARK_LOOK];
                return (
                  <span
                    key={`pause-${m.letters}`}
                    title={markLook.title(m.seconds)}
                    className="absolute z-10 top-0 bottom-0 w-3 -ml-1.5 cursor-default"
                    style={{ left: `${pct(m.t)}%` }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      onSkipPause?.(u, m.letters, m.state !== 'skipped');
                    }}
                  >
                    <span className={`absolute top-1 bottom-1 left-1/2 -ml-px w-0 border-l-2 border-dashed ${markLook.tick}`} />
                  </span>
                );
              })}
            {/* Expert: a fast to a slow read, in the colour of how it fits */}
            {u.expert && !cut && !quiet && (
              <span
                aria-hidden="true"
                className="absolute bottom-[7px] h-[2px] rounded-full pointer-events-none"
                style={{
                  left: `${pct(start + u.expert.low)}%`,
                  width: `${Math.max(0.2, pct(start + u.expert.high) - pct(start + u.expert.low))}%`,
                  background: STATUS_HEX[u.status],
                }}
              />
            )}
            {WINDOW_SECONDS <= LIP_MARK_SECONDS && !quiet && u.expert?.dubLips.map((t, n) => <LipMark key={`lip-${n}`} left={`${pct(lineTimeAt(u, t))}%`} />)}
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
            {/* Pointed at: a dot at every gap the line can be cut at, cyan where the original speaker pauses */}
            {cutPreview?.key === u.key &&
              !placeDrag &&
              !stretchDraft &&
              (() => {
                const p = parts.find((q) => q.index === cutPreview.part);
                if (!p) return null;
                return gapsOf(u, p).map((g) => {
                  const on = knifeOut?.key === u.key && knifeOut.k === g.k;
                  const size = on ? 8 : g.srcPause !== null ? 6 : g.punct ? 5 : 4;
                  return (
                    <span
                      key={`gap-${g.k}`}
                      aria-hidden="true"
                      className={`absolute z-20 bottom-[3px] rounded-full pointer-events-none cut-dot ${g.srcPause !== null && !on ? 'cut-dot-pause' : ''}`}
                      style={{
                        left: `calc(${pct(g.t)}% - ${size / 2}px)`,
                        width: size,
                        height: size,
                        background: on ? knifeTone : g.srcPause !== null ? KNIFE_TONE.pause : g.punct ? '#cbd5e1' : '#64748b',
                        boxShadow: on ? `0 0 0 1.5px rgb(2 6 23 / 0.9), 0 0 8px ${knifeTone}` : '0 0 0 1.5px rgb(2 6 23 / 0.85)',
                      }}
                    />
                  );
                });
              })()}
            {/* Near a gap but not on it: a faint line where S would cut */}
            {cutPreview?.key === u.key && !cutPreview.armed && !placeDrag && !stretchDraft && (
              <span
                aria-hidden="true"
                className={`absolute z-10 top-0.5 bottom-0.5 w-0 border-l border-dashed pointer-events-none ${cutPreview.punct || cutPreview.srcPause !== null ? 'border-slate-300/70' : 'border-amber-300/60'}`}
                style={{ left: `${pct(cutPreview.t)}%` }}
              />
            )}
            {/* The knife is out: where the rest of the line would go, the cut itself, and what it cuts between */}
            {knifeOut?.key === u.key && ghost && (
              <span
                aria-hidden="true"
                className="absolute z-10 top-1 bottom-1 rounded border border-dashed pointer-events-none cut-dot"
                style={{
                  left: `${pct(ghost.start)}%`,
                  width: `${Math.max(0.3, pct(ghost.end) - pct(ghost.start))}%`,
                  borderColor: withAlpha(knifeTone, 0.85),
                  background: withAlpha(knifeTone, 0.07),
                }}
              />
            )}
            {knifeOut?.key === u.key &&
              (() => {
                const words = shapes.get(u.key)?.words ?? estimatedWords(u);
                const at = pct(knifeOut.t);
                return (
                  <>
                    {/* Just a light line where it cuts */}
                    <span
                      aria-hidden="true"
                      className="absolute z-20 top-0.5 bottom-0.5 w-px -ml-px rounded-full pointer-events-none"
                      style={{ left: `${at}%`, background: withAlpha(knifeTone, 0.8), boxShadow: `0 0 3px ${withAlpha(knifeTone, 0.35)}` }}
                    />
                    <span
                      aria-hidden="true"
                      className="absolute z-30 top-0.5 rounded-md bg-slate-100 px-1.5 text-[10.5px] leading-[15px] text-slate-950 whitespace-nowrap pointer-events-none shadow-lg"
                      style={{ left: `${at}%`, transform: at > 62 ? 'translateX(calc(-100% - 11px))' : 'translateX(11px)' }}
                    >
                      {words[knifeOut.k]?.text} <span className="font-semibold" style={{ color: knifeOut.srcPause !== null ? '#0891b2' : '#b45309' }}>┊</span> {words[knifeOut.k + 1]?.text}
                      <span className="font-mono text-slate-500"> · {knifeOut.into.toFixed(1)} s in</span>
                      {knifeOut.srcPause !== null && <span className="font-mono text-cyan-700"> · original pauses {knifeOut.srcPause.toFixed(1)} s</span>}
                      <span className="text-slate-500"> · click to cut</span>
                    </span>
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
      {/* Wave: the same swells, bright, shown up to the playhead (ReviewWaveformPlayer clips this layer every frame) */}
      {look === 'wave' && (
        <div data-played-lane="" className="absolute inset-0 pointer-events-none" style={PLAYED_LANE}>
          {visible.map((u) => {
            const parts = partsOf.get(u.key) ?? lanePartsOf(u);
            return parts.map((p) => (
              <span key={`${u.key}-${p.index}`} className="absolute" style={{ ...clip, left: `${pct(p.start)}%`, width: `${Math.max(0.1, pct(partEnd(p)) - pct(p.start))}%` }}>
                {waveOf(u, p, parts.length, tintOf(hueOf(u.index), 0.45))}
              </span>
            ));
          })}
        </div>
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
        title={`Dub about ${unit.estimate.toFixed(1)} s (a guess from the text) · room ${unit.slot.toFixed(1)} s · the original speaker talks ${unit.spoken.toFixed(1)} s (white tick)`}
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

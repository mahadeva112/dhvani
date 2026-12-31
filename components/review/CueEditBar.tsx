import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Combine, Headphones, Languages, Loader2, Redo2, RotateCcw, Scissors, Undo2, X } from 'lucide-react';
import { AudioSegment } from '../../types';
import { HistoryMenu, type ProjectHistoryView } from '../HistoryMenu';
import { ToolTip } from './ReviewMenus';
import {
  PAUSE_SECONDS,
  cueTokens,
  joinCues,
  moveCut,
  moveDubBreak,
  nearestCut,
  splitCue,
  splitCueAtDub,
  targetTextOf,
  type SplitResult,
} from '../../services/cueEdit';

/** Seconds played either side of a cut by Hear. */
const HEAR_SECONDS = 1.2;

/** A slider, tick box or button has no typing to undo: Ctrl+Z there is the project's. */
const NOT_TYPED = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file']);
const isTyping = (el: EventTarget | null) => {
  const node = el as HTMLElement | null;
  if (node?.tagName === 'INPUT' && NOT_TYPED.has((node as HTMLInputElement).type)) return false;
  return Boolean(node && (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.tagName === 'SELECT' || node.isContentEditable));
};

const seconds = (s: number) => `${s.toFixed(2)} s`;

interface CueEditingOptions {
  /** Off outside the Review editor, so the keys do nothing there. */
  enabled: boolean;
  segments: AudioSegment[];
  onReplaceSegments: (segments: AudioSegment[]) => void;
  /** Where the playhead is on the original's clock. */
  getPlayhead: () => number;
  /** Plays the original between two times. */
  onHear: (start: number, end: number) => void;
  /** Translates the given cues on their own; omitted hides Re-translate. */
  retranslate?: (cues: AudioSegment[]) => Promise<{ segments: AudioSegment[]; untranslatedCueIds: string[] }>;
}

export interface CueEditing {
  /** The word the next split starts the second cue with, picked in the Original text. */
  caret: { id: string | number; k: number } | null;
  pickWord: (id: string | number, k: number) => void;
  /** The cue left of the cut being worked on. */
  boundaryId: string | number | null;
  selectBoundary: (id: string | number | null) => void;
  splitAtCaret: () => void;
  splitAtPlayhead: () => void;
  /** Splits a cue at the caret when it's in that cue, else at the playhead when that's in it. */
  splitCueHere: (id: string | number) => void;
  /**
   * Enter in a dub line: the cue is cut where its text was broken, the two
   * halves kept as typed. Returns the second cue's id; null when the caret is
   * at the start or the end, so there is nothing to cut.
   */
  splitAtDub: (id: string | number, value: string, caret: number) => string | number | null;
  join: (id: string | number) => void;
  nudge: (direction: -1 | 1) => void;
  /** Drags the cut after a cue to the word gap nearest `time`; one undo step per drag. */
  dragCut: (leftId: string | number, time: number, phase: 'start' | 'move' | 'end') => void;
  setDubBreak: (k: number) => void;
  retranslateHalves: () => void;
  canRetranslate: boolean;
  retranslating: boolean;
  hear: () => void;
  notice: string | null;
  clear: () => void;
}

/**
 * Split, join and cut adjustments for the Review step. Undo is the project's
 * script history (ReviewUndo), which keeps these with the text edits.
 */
export function useCueEditing({ enabled, segments, onReplaceSegments, getPlayhead, onHear, retranslate }: CueEditingOptions): CueEditing {
  const [caret, setCaret] = useState<CueEditing['caret']>(null);
  const [boundaryId, setBoundaryId] = useState<string | number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [retranslating, setRetranslating] = useState(false);
  const latest = useRef(segments);
  latest.current = segments;

  const indexOf = (id: string | number | null) => (id === null ? -1 : segments.findIndex((seg) => String(seg.id) === String(id)));
  const boundaryIndex = indexOf(boundaryId);
  const hasBoundary = boundaryIndex >= 0 && boundaryIndex < segments.length - 1;

  const commit = (next: AudioSegment[], boundary: string | number | null) => {
    onReplaceSegments(next);
    setBoundaryId(boundary);
    setCaret(null);
  };

  const splitAt = (id: string | number, k: number) => {
    const i = indexOf(id);
    if (i < 0) return;
    const result = splitCue(segments[i], k, `${segments[i].id}-${Date.now().toString(36)}`);
    if (!result) {
      setNotice('Pick a word after the first one: the cue is split before it.');
      return;
    }
    placeSplit(i, result);
  };

  const splitAtDub = (id: string | number, value: string, caret: number) => {
    const i = indexOf(id);
    if (i < 0) return null;
    const result = splitCueAtDub(segments[i], value.slice(0, caret), value.slice(caret), `${segments[i].id}-${Date.now().toString(36)}`);
    if (!result) return null;
    placeSplit(i, result);
    return result.second.id;
  };

  const placeSplit = (i: number, result: SplitResult) => {
    const next = [...segments];
    next.splice(i, 1, result.first, result.second);
    commit(next, result.first.id);
    const n = i + 1;
    const check = result.clean ? '' : ' Check where the dub text broke.';
    setNotice(
      !result.measured
        ? `Split #${n}. This cue has no word timings, so the cut's time is estimated from word lengths.${check}`
        : result.pause >= PAUSE_SECONDS
          ? `Split #${n} where the speaker pauses ${seconds(result.pause)}.${check}`
          : `Split #${n} mid-phrase, with no pause: Sync still voices both cues as one line.${check}`
    );
  };

  const splitAtPlayhead = () => {
    const t = getPlayhead();
    const seg = segments.find((s) => t > s.startTime && t < s.endTime);
    if (!seg) {
      setNotice('Put the playhead inside a cue to split it, or click a word in the Original text.');
      return;
    }
    const { tokens } = cueTokens(seg);
    if (tokens.length < 2) {
      setNotice('This cue has a single word, so there is nowhere to split it.');
      return;
    }
    splitAt(seg.id, nearestCut(tokens, t));
  };

  const splitAtCaret = () => {
    if (caret) splitAt(caret.id, caret.k);
  };

  const splitCueHere = (id: string | number) => {
    if (caret && String(caret.id) === String(id)) return splitAt(id, caret.k);
    const seg = segments[indexOf(id)];
    const t = getPlayhead();
    if (seg && t > seg.startTime && t < seg.endTime) return splitAtPlayhead();
    setNotice('Click the word the second cue should start with, or play to the point and press Ctrl+Enter.');
  };

  const join = (id: string | number) => {
    const i = indexOf(id);
    if (i < 0 || i >= segments.length - 1) return;
    const next = [...segments];
    next.splice(i, 2, joinCues(segments[i], segments[i + 1]));
    commit(next, null);
    setNotice(`Joined #${i + 1} and #${i + 2}.`);
  };

  const nudge = (direction: -1 | 1) => {
    if (!hasBoundary) return;
    const a = segments[boundaryIndex];
    const b = segments[boundaryIndex + 1];
    const moved = moveCut(a, b, cueTokens(a).tokens.length + direction);
    if (!moved) return;
    const next = [...segments];
    next.splice(boundaryIndex, 2, ...moved);
    commit(next, a.id);
    setNotice(`Cut moved one word ${direction < 0 ? 'left' : 'right'}. Each cue kept its dub text.`);
  };

  const dragStart = useRef<AudioSegment[] | null>(null);
  const dragCut = (leftId: string | number, time: number, phase: 'start' | 'move' | 'end') => {
    if (phase === 'start') {
      dragStart.current = latest.current;
      setBoundaryId(leftId);
      setCaret(null);
      setNotice(null);
      return;
    }
    const before = dragStart.current;
    if (!before) return;
    const current = latest.current;
    const i = current.findIndex((seg) => String(seg.id) === String(leftId));
    if (phase === 'move' && i >= 0 && i < current.length - 1) {
      const a = current[i];
      const b = current[i + 1];
      const moved = moveCut(a, b, nearestCut([...cueTokens(a).tokens, ...cueTokens(b).tokens], time));
      if (!moved) return;
      const next = [...current];
      next.splice(i, 2, ...moved);
      // Read by the next move before the new cues come back as props.
      latest.current = next;
      onReplaceSegments(next);
      return;
    }
    if (phase === 'end') {
      dragStart.current = null;
      if (current === before) return;
      setNotice('Cut moved. Each cue kept its dub text; move the dub break below if it should follow.');
    }
  };

  const setDubBreak = (k: number) => {
    if (!hasBoundary) return;
    const next = [...segments];
    next.splice(boundaryIndex, 2, ...moveDubBreak(segments[boundaryIndex], segments[boundaryIndex + 1], k));
    commit(next, segments[boundaryIndex].id);
    setNotice(null);
  };

  const retranslateHalves = async () => {
    if (!hasBoundary || !retranslate || retranslating) return;
    const pair = [segments[boundaryIndex], segments[boundaryIndex + 1]];
    setRetranslating(true);
    setNotice('Translating each half on its own…');
    try {
      const { segments: done, untranslatedCueIds } = await retranslate(pair);
      if (untranslatedCueIds.length === pair.length) {
        setNotice('The translation came back empty. The dub text is as it was.');
        return;
      }
      const byId = new Map(done.map((seg) => [String(seg.id), seg]));
      // Applied to the cues as they are now, in case anything changed while it ran.
      const current = latest.current;
      const next = current.map((seg) => {
        const fresh = byId.get(String(seg.id));
        return fresh ? { ...seg, textTarget: targetTextOf(fresh), targetText: targetTextOf(fresh) } : seg;
      });
      onReplaceSegments(next);
      setNotice('Both halves re-translated.');
    } catch (err: any) {
      setNotice(`Couldn't re-translate: ${err?.message || err}. The dub text is as it was.`);
    } finally {
      setRetranslating(false);
    }
  };

  const hear = () => {
    if (!hasBoundary) return;
    const cut = (segments[boundaryIndex].endTime + segments[boundaryIndex + 1].startTime) / 2;
    onHear(Math.max(0, cut - HEAR_SECONDS), cut + HEAR_SECONDS);
  };

  const clear = useCallback(() => {
    setCaret(null);
    setBoundaryId(null);
    setNotice(null);
  }, []);

  const pickWord = (id: string | number, k: number) => {
    setCaret({ id, k });
    setNotice(k === 0 ? 'That is the first word. Pick a later one to split before it.' : null);
  };

  const editing: CueEditing = {
    caret,
    pickWord,
    boundaryId: hasBoundary ? boundaryId : null,
    selectBoundary: (id) => {
      setBoundaryId(id);
      setNotice(null);
    },
    splitAtCaret,
    splitAtPlayhead,
    splitCueHere,
    splitAtDub,
    join,
    nudge,
    dragCut,
    setDubBreak,
    retranslateHalves,
    canRetranslate: Boolean(retranslate),
    retranslating,
    hear,
    notice,
    clear,
  };

  // The keys read the latest state through a ref, so the listener is added once.
  const keys = useRef(editing);
  keys.current = editing;
  const getPlayheadRef = useRef(getPlayhead);
  getPlayheadRef.current = getPlayhead;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const ed = keys.current;
      const key = e.key.toLowerCase();
      const mod = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
      // The cue whose row is being typed in; else the one under the playhead.
      const rowCue = () => {
        const card = (e.target as HTMLElement | null)?.closest?.('[id^="cue-card-"]');
        return card ? card.id.slice('cue-card-'.length) : null;
      };
      const playheadCue = () => {
        const t = getPlayheadRef.current();
        return latest.current.find((s) => t >= s.startTime && t <= s.endTime)?.id ?? null;
      };
      /*
       * Ctrl + Enter / M / B and, with a cut picked, Alt + ← → and Esc work while
       * typing too (2026-11-29): a click on a line now starts typing in it, so the
       * plain S, M and H would only ever type letters.
       */
      if (mod && e.key === 'Enter') {
        const id = rowCue();
        if (ed.caret) ed.splitAtCaret();
        else if (id !== null) ed.splitCueHere(id);
        else ed.splitAtPlayhead();
      } else if (mod && key === 'm') {
        const id = ed.boundaryId ?? rowCue() ?? playheadCue();
        if (id === null) return;
        ed.join(id);
      } else if (mod && key === 'b') {
        const id = rowCue() ?? playheadCue();
        if (id === null) return;
        ed.selectBoundary(id);
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        if (ed.boundaryId === null) return;
        ed.nudge(e.key === 'ArrowLeft' ? -1 : 1);
      } else if (e.key === 'Escape' && isTyping(e.target)) {
        if (ed.boundaryId === null && !ed.caret) return;
        ed.clear();
      } else if (isTyping(e.target)) {
        return;
      } else if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      } else if (key === 's') {
        if (ed.caret) ed.splitAtCaret();
        else ed.splitAtPlayhead();
      } else if (key === 'm') {
        if (ed.boundaryId !== null) ed.join(ed.boundaryId);
        else {
          const t = getPlayheadRef.current();
          const seg = latest.current.find((s) => t >= s.startTime && t <= s.endTime);
          if (!seg) return;
          ed.join(seg.id);
        }
      } else if (key === 'h') {
        if (ed.boundaryId === null) return;
        ed.hear();
      } else if (e.key === 'Escape') {
        if (ed.boundaryId === null && !ed.caret && !ed.notice) return;
        ed.clear();
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);

  return editing;
}

/** The script's undo history as the Review step shows it; a label is null where there is nothing to do. */
export interface ReviewUndo {
  undoLabel: string | null;
  redoLabel: string | null;
  /** Where undo stops, e.g. "the AI translation". */
  baseLabel: string | null;
  undo: () => void;
  redo: () => void;
  backToBase: () => void;
  /** The project's whole history, for the History list. */
  history?: ProjectHistoryView;
}

/**
 * Ctrl+Z, and Ctrl+Shift+Z or Ctrl+Y, step through the script's history, in
 * the script's text boxes too (marked data-review-text): the browser's own
 * undo there forgets everything once the box loses focus. A box that handles
 * the key first (a draft it throws away) marks it handled.
 */
export function useReviewUndoKeys(enabled: boolean, history: ReviewUndo) {
  const latest = useRef(history);
  latest.current = history;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented) return;
      const key = e.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const el = e.target as HTMLElement | null;
      if (isTyping(el) && !el?.closest('[data-review-text]')) return;
      e.preventDefault();
      if (key === 'y' || e.shiftKey) latest.current.redo();
      else latest.current.undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}

const Key = ({ children }: { children: React.ReactNode }) => (
  <kbd className="ml-1 px-1 rounded border border-slate-700 font-mono text-[10px] text-slate-400">{children}</kbd>
);

const barButton =
  'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg border border-edge text-xs text-slate-300 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-default';

const headButton =
  'inline-flex items-center gap-1.5 h-[30px] px-2 rounded-lg border border-edge text-xs text-slate-300 hover:text-slate-100 hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-default';

/**
 * Split, Undo, Redo, History and Back to the first translation, small, for
 * the player's top bar. What the last edit did is in Undo's tooltip (and its
 * label on wide screens); the keys are in the player's ? hints.
 */
/** One of the edit buttons in Review's ⋯: its icon over its name, the rest in its tip. */
const editTile =
  'w-full flex flex-col items-center gap-1 pt-1.5 pb-1 rounded-lg text-[11px] text-slate-300 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-default';

export function CueEditButtons({ editing, history, tiles = false }: { editing: CueEditing; history: ReviewUndo; /** Named tiles for Review's ⋯ menu (Mock A, 2026-12-07), keys and details in each tip. */ tiles?: boolean }) {
  if (tiles) {
    const split = editing.caret ? 'Split before the picked word' : 'Split the cue at the playhead';
    return (
      <div role="toolbar" aria-label="Edit" className="grid grid-flow-col auto-cols-fr gap-1">
        <div className="group relative">
          <button type="button" onClick={() => (editing.caret ? editing.splitAtCaret() : editing.splitAtPlayhead())} aria-label={split} className={editTile}>
            <Scissors className="w-4 h-4" />
            Split
          </button>
          <ToolTip title="Split" keys="S" detail={editing.caret ? 'before the word you picked' : 'at the playhead, at the nearest word gap'} />
        </div>
        <div className="group relative">
          <button type="button" onClick={history.undo} disabled={!history.undoLabel} aria-label="Undo" className={editTile}>
            <Undo2 className="w-4 h-4" />
            Undo
          </button>
          <ToolTip title="Undo" keys="Ctrl Z" detail={history.undoLabel || 'nothing to undo'} />
        </div>
        <div className="group relative">
          <button type="button" onClick={history.redo} disabled={!history.redoLabel} aria-label="Redo" className={editTile}>
            <Redo2 className="w-4 h-4" />
            Redo
          </button>
          <ToolTip title="Redo" keys="Ctrl Shift Z" detail={history.redoLabel || 'nothing to redo'} />
        </div>
        {history.history && history.history.entries.length > 1 && <HistoryMenu history={history.history} tile />}
        {history.baseLabel && (
          <div className="group relative">
            <button
              type="button"
              onClick={() => {
                if (window.confirm(`Put every line back to ${history.baseLabel}? Your edits since are kept in Undo: Ctrl+Z brings them back.`)) {
                  history.backToBase();
                }
              }}
              aria-label={`Back to ${history.baseLabel}`}
              className={editTile}
            >
              <RotateCcw className="w-4 h-4" />
              To AI
            </button>
            <ToolTip align="right" title={`Back to ${history.baseLabel}`} detail="every line as it was then; Undo brings your edits back" />
          </div>
        )}
      </div>
    );
  }
  return (
    <div role="toolbar" aria-label="Edit" className="flex items-center gap-1 pr-1.5 mr-0.5 border-r border-edge">
      <button
        type="button"
        onClick={() => (editing.caret ? editing.splitAtCaret() : editing.splitAtPlayhead())}
        className={headButton}
        title={editing.caret ? 'Split before the word you picked (S or Ctrl+Enter)' : 'Split the cue at the playhead, at the nearest word gap (S)'}
      >
        <Scissors className="w-3.5 h-3.5" />
        Split
        <Key>S</Key>
      </button>
      <button
        type="button"
        onClick={history.undo}
        disabled={!history.undoLabel}
        className={headButton}
        title={history.undoLabel ? `Undo: ${history.undoLabel} (Ctrl+Z)` : 'Nothing to undo'}
      >
        <Undo2 className="w-3.5 h-3.5" />
        Undo
      </button>
      <button
        type="button"
        onClick={history.redo}
        disabled={!history.redoLabel}
        className={headButton}
        title={history.redoLabel ? `Redo: ${history.redoLabel} (Ctrl+Shift+Z)` : 'Nothing to redo'}
        aria-label="Redo"
      >
        <Redo2 className="w-3.5 h-3.5" />
      </button>
      {/* Its place is kept before the first edit, so the buttons beside it stay where they are. */}
      {history.history && (
        <span className={history.history.entries.length > 1 ? 'contents' : 'invisible'}>
          <HistoryMenu history={history.history} compact />
        </span>
      )}
      {history.baseLabel && (
        <button
          type="button"
          onClick={() => {
            if (window.confirm(`Put every line back to ${history.baseLabel}? Your edits since are kept in Undo: Ctrl+Z brings them back.`)) {
              history.backToBase();
            }
          }}
          className={headButton}
          title={`Back to ${history.baseLabel}: every line as it was then. Undo brings your edits back.`}
          aria-label={`Back to ${history.baseLabel}`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

/** Over the list, only while a cut is picked: its tools. */
export function CueEditNotice({
  editing,
  segments,
  cueNumber,
}: {
  editing: CueEditing;
  segments: AudioSegment[];
  cueNumber: (id: string | number) => number;
}) {
  const i = editing.boundaryId === null ? -1 : segments.findIndex((seg) => String(seg.id) === String(editing.boundaryId));
  const a = i >= 0 ? segments[i] : null;
  const b = i >= 0 ? segments[i + 1] : null;
  if (!a || !b) return null;
  return (
    <div className="bg-slate-900/90 border border-edge rounded-2xl px-3 py-2 text-xs">
      <CutTools editing={editing} a={a} b={b} n={cueNumber(a.id)} flush />
    </div>
  );
}

/**
 * What the last edit did, or the word picked to split before: it comes and
 * goes by itself, so it floats over the foot of the list (its nearest
 * `relative` box) and moves nothing. The standing hint (S, M, a word in
 * Original) lives in the ? hints.
 */
export function CueEditToast({
  editing,
  cueNumber,
  className = 'bottom-3',
}: {
  editing: CueEditing;
  cueNumber: (id: string | number) => number;
  /** How far over the foot it floats. */
  className?: string;
}) {
  // A notice goes after a while, or on ×; one still working stays.
  const [hidden, setHidden] = useState<string | null>(null);
  useEffect(() => {
    if (!editing.notice || editing.retranslating) return;
    const timer = setTimeout(() => setHidden(editing.notice), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [editing.notice, editing.retranslating]);
  const notice = editing.notice && editing.notice !== hidden ? editing.notice : null;
  const message = notice ?? (editing.caret ? `Split before the picked word in #${cueNumber(editing.caret.id)} with S or Ctrl+Enter.` : null);
  if (!message) return null;
  return (
    <div className={`absolute inset-x-3 z-30 flex justify-center pointer-events-none ${className}`}>
      <div className="max-w-[40rem] flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs shadow-xl shadow-black/50">
        <p className="min-w-0 text-slate-200" aria-live="polite">
          {message}
        </p>
        {notice && (
          <button
            type="button"
            onClick={() => setHidden(notice)}
            className="pointer-events-auto w-6 h-6 shrink-0 inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-200 hover:bg-slate-800 cursor-default"
            aria-label="Hide this note"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

/** How long an edit's note stays. */
const NOTICE_MS = 8000;

function CutTools({ editing, a, b, n, flush = false }: { editing: CueEditing; a: AudioSegment; b: AudioSegment; n: number; flush?: boolean }) {
  const { tokens, measured } = cueTokens(a);
  const lastWord = tokens[tokens.length - 1]?.text ?? '';
  const pause = Math.max(0, b.startTime - a.endTime);
  const firstDub = targetTextOf(a).split(/\s+/).filter(Boolean);
  const dub = [...firstDub, ...targetTextOf(b).split(/\s+/).filter(Boolean)];

  return (
    <div className={`${flush ? '' : 'mt-2 pt-2 border-t border-edge'} space-y-2`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-medium text-slate-200">
          Cut #{n} | #{n + 1}
        </span>
        <span className="text-slate-500">
          after “{lastWord}” ·{' '}
          {!measured ? 'no word timings, time estimated' : pause >= PAUSE_SECONDS ? `pause ${seconds(pause)}` : 'no pause, voiced as one line'}
        </span>
        <span className="flex-1" />
        <button type="button" onClick={() => editing.nudge(-1)} className={barButton} title="Move the cut one word left (Alt+←)" aria-label="Move the cut one word left">
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>
        <button type="button" onClick={() => editing.nudge(1)} className={barButton} title="Move the cut one word right (Alt+→)" aria-label="Move the cut one word right">
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
        <button type="button" onClick={editing.hear} className={barButton} title="Play the original either side of the cut (H)">
          <Headphones className="w-3.5 h-3.5" />
          Hear
          <Key>H</Key>
        </button>
        <button type="button" onClick={() => editing.join(a.id)} className={barButton} title="Join the two cues again (M)">
          <Combine className="w-3.5 h-3.5" />
          Join
          <Key>M</Key>
        </button>
        <button
          type="button"
          onClick={() => editing.selectBoundary(null)}
          className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-200 hover:bg-slate-800 cursor-default"
          title="Close (Esc)"
          aria-label="Close the cut tools"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex flex-wrap items-start gap-2">
        <span className="text-slate-500 pt-1">Dub</span>
        {dub.length === 0 ? (
          <span className="text-slate-500 pt-1">No dub text yet.</span>
        ) : (
          <p className="flex-1 min-w-0 leading-7 text-sm text-slate-200" aria-label="Click between two words to move where the dub text breaks">
            {dub.map((word, j) => (
              <React.Fragment key={j}>
                {j > 0 && (
                  <button
                    type="button"
                    onClick={() => editing.setDubBreak(j)}
                    className={`inline-block align-middle h-5 rounded-sm cursor-default ${
                      j === firstDub.length ? 'w-[3px] mx-1 bg-indigo-400' : 'w-2.5 hover:bg-indigo-500/30'
                    }`}
                    title={j === firstDub.length ? 'The dub text breaks here' : 'Break the dub text here'}
                    aria-label={`Break the dub text before “${word}”`}
                  />
                )}
                <span className={`px-0.5 rounded ${j < firstDub.length ? 'bg-indigo-500/15' : 'bg-violet-500/15'}`}>{word}</span>
              </React.Fragment>
            ))}
          </p>
        )}
        {editing.canRetranslate && (
          <button type="button" onClick={editing.retranslateHalves} disabled={editing.retranslating} className={barButton} title="Translate each half on its own, with the project's prompt">
            {editing.retranslating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Languages className="w-3.5 h-3.5" />}
            Re-translate halves
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * A cue's original text as words that can be clicked: the click puts the
 * split caret before that word and moves the playhead to it. Falls back to
 * plain text when the words don't line up with the cue's timed words.
 */
export function PickableWords({
  segment,
  text,
  caretK,
  onPick,
}: {
  segment: AudioSegment;
  text: string;
  caretK: number | null;
  onPick: (k: number, start: number) => void;
}) {
  const words = text.split(/\s+/).filter(Boolean);
  const { tokens } = cueTokens(segment);
  if (words.length < 2 || words.length !== tokens.length) return <>{text}</>;
  return (
    <>
      {words.map((word, k) => (
        <React.Fragment key={k}>
          {k > 0 && ' '}
          {caretK === k && <span className="inline-block w-0.5 h-[1.1em] align-text-bottom bg-indigo-400 mr-0.5 animate-pulse" aria-hidden="true" />}
          <span
            onClick={() => onPick(k, tokens[k].start)}
            className="cursor-text rounded hover:bg-slate-800/80"
            title="Split before this word: click, then S"
          >
            {word}
          </span>
        </React.Fragment>
      ))}
    </>
  );
}

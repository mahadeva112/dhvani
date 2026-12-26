import React, { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ArrowDown, ArrowUp, ClipboardPaste, Copy, Keyboard, Languages, Pause, Play, Scissors, TextSelect } from 'lucide-react';
import { AudioSegment } from '../../types';
import { scrollWithin } from '../scrollWithin';
import { PopupMenu, type MenuItem } from '../VideoInsertLane';
import { transliterateTextSmart, transliterateWordOffline } from '../../services/indicTransliteration';
import { distributeLineText } from '../../services/syncService';
import {
  asOneLine,
  caretAt,
  cutScriptRange,
  deleteReach,
  isCaret,
  isWholeWords,
  lineGapAt,
  moveScriptLines,
  moveScriptRange,
  pasteScript,
  replaceScriptRange,
  textOfRange,
  wholeLinesOf,
  type ScriptEdit,
  type ScriptRange,
} from '../../services/scriptEditing';
import { buildScriptParagraphs } from './passages';
import { usePhoneticTyping } from './usePhoneticTyping';
import { lineField, lineText, pointUnder, readSelection, scriptLines, writeLine, writeSelection, type ScriptSelection } from './scriptDoc';
import { DOCX_MIME, buildScriptDocx, scriptDocxFileName, scriptDocxRows } from '../../services/scriptDocx';
import { saveFileAs } from '../../services/saveFile';

export interface LinePacing {
  level: 'natural' | 'tight' | 'fast';
  cps: number;
  /** The sync line the cue is in, when the pace is that line's Sync fit: its cues are counted once. */
  lineKey?: string;
  /** Seconds the line ends before the original speaker stops, when it ends early. */
  endsEarlyBy: number | null;
}

/** A line while its fit is not shown. */
const NO_PACE: LinePacing = { level: 'natural', cps: 0, endsEarlyBy: null };

const formatTime = (sec: number) => {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
};

const formatLength = (sec: number) => (sec >= 90 ? `${Math.round(sec / 60)} min` : `${Math.round(sec)} s`);

/** A cue's text as one sentence of the paragraph; a cue is one line, so a break inside it is read as a space. */
const asLine = (text: string) => text.replace(/\s*\n\s*/g, ' ');

const CELL_TEXT = 'px-3 py-2.5 leading-[1.75] break-words [overflow-wrap:anywhere]';

// The light wash on the line being heard.
const PLAYING_WASH = 'bg-amber-200/[0.14]';

/** How long typing rests before it is saved. */
const SAVE_AFTER_MS = 1000;

/**
 * One line of the dub, in the box the whole column is typed in. The view
 * writes what is typed into the page itself; only a change from outside (an
 * undo, another tool) is written here, so typing never moves the caret.
 */
function DubLine({ text, cueId, ...rest }: { text: string; cueId: string } & Omit<React.HTMLAttributes<HTMLSpanElement>, 'children'>) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (ref.current) writeLine(ref.current, text);
  }, [text]);
  return <span ref={ref} data-dub-cue={cueId} {...rest} />;
}

/**
 * The Script view's Word file (from Review's ⋯ since 2026-11-27): every
 * passage, not just those shown, the original's paragraph left, the dub's right.
 */
export async function saveScriptWord(args: {
  segments: AudioSegment[];
  sourceLanguage: string;
  targetLanguage: string;
  getSourceText: (seg: AudioSegment) => string;
  getTargetText: (seg: AudioSegment) => string;
  /** The file's heading, e.g. the media's name. */
  title?: string;
  /** The file's name without ".docx": the project's name. */
  fileStem: string;
}) {
  const { segments, sourceLanguage, targetLanguage, getSourceText, getTargetText, title, fileStem } = args;
  const build = async () =>
    new Blob(
      [
        await buildScriptDocx({
          title: title || `${targetLanguage || 'Dub'} script`,
          sourceLanguage,
          targetLanguage,
          rows: scriptDocxRows(segments, getSourceText, getTargetText),
        }),
      ],
      { type: DOCX_MIME }
    );
  await saveFileAs(build, scriptDocxFileName(fileStem), { description: 'Word document', mime: DOCX_MIME, extension: '.docx', archive: 'script' });
}

interface ScriptTableViewProps {
  segments: AudioSegment[];
  /** Paragraphs shown: those with at least one of these cues, so search and the pacing filter still narrow the table. */
  visibleIds: Set<string>;
  sourceLanguage: string;
  targetLanguage: string;
  getSourceText: (seg: AudioSegment) => string;
  getTargetText: (seg: AudioSegment) => string;
  /** Writes several cues' dub lines in one change. */
  onUpdateLines: (lines: { id: string | number; text: string }[]) => void;
  /** How a line fits its cue, worked out from the text being typed: for the red and amber behind it and the counts beside its paragraph; none leaves the script plain (Review's Fit button is off). */
  getPacing?: (seg: AudioSegment, text: string) => LinePacing;
  /** What the lines marked fast are called: "too fast" by characters, "too long" by the Sync fit. */
  fastLabel?: string;
  activeSegmentId: string | number | null;
  isPlaying: boolean;
  onSeek: (time: number) => void;
  /** Plays the original from a paragraph's start and stops at its end. */
  onPlayPassage: (start: number, end: number) => void;
  onTogglePlay: () => void;
  fontSize?: number;
  /** Opens the on-screen phonetic keyboard on a line, as from a cue in the Cues table. */
  onOpenKeyboard?: (seg: AudioSegment) => void;
  /** A narrow side panel (Turbo's Script): the Paragraph column keeps only its number and play button. */
  narrow?: boolean;
}

/**
 * The script as a plain table of long paragraphs, sized from the script's
 * length: the original's running text beside the dub's. The dub column is one
 * document: select, cut, paste and drag across lines and paragraphs. Under it
 * every line stays its own cue's, by the rules of services/scriptEditing.
 */
export function ScriptTableView({
  segments,
  visibleIds,
  sourceLanguage,
  targetLanguage,
  getSourceText,
  getTargetText,
  onUpdateLines,
  getPacing,
  fastLabel = 'too fast',
  activeSegmentId,
  isPlaying,
  onSeek,
  onPlayPassage,
  onTogglePlay,
  fontSize = 15,
  narrow = false,
  onOpenKeyboard,
}: ScriptTableViewProps) {
  const cellText = narrow ? CELL_TEXT.replace('px-3', 'px-2') : CELL_TEXT;
  // The getter is a new function each render; the paragraphs only change with the cues.
  const sourceOf = useRef(getSourceText);
  sourceOf.current = getSourceText;
  const passages = useMemo(() => buildScriptParagraphs(segments, (seg) => sourceOf.current(seg)), [segments]);
  const shown = passages.filter((p) => p.cues.some((seg) => visibleIds.has(String(seg.id))));
  const multiSpeaker = useMemo(() => new Set(segments.map((seg) => seg.speaker || '')).size > 1, [segments]);

  // The lines on the page, in reading order; a place in the script counts in these.
  const lines = shown.flatMap((p) => p.cues);
  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  // Put up when an input method or an extension broke the lines apart: the column is drawn anew.
  const [epoch, setEpoch] = useState(0);
  // The line the caret is in, while the script is being typed in.
  const [caretId, setCaretId] = useState<string | null>(null);
  const caretRef = useRef<string | null>(null);
  const moveCaretTo = (id: string | null) => {
    caretRef.current = id;
    setCaretId(id);
  };
  const phonetic = usePhoneticTyping(targetLanguage);

  // Lines changed here that the project doesn't show yet; `dirty` ones are still to be sent to it.
  const drafts = useRef(new Map<string, { text: string; dirty: boolean }>());
  const seenSegments = useRef(segments);
  if (seenSegments.current !== segments) {
    seenSegments.current = segments;
    for (const [id, draft] of drafts.current) if (!draft.dirty) drafts.current.delete(id);
  }
  const savedOf = (seg: AudioSegment) => asLine(getTargetText(seg));
  const textNow = (seg: AudioSegment) => drafts.current.get(String(seg.id))?.text ?? savedOf(seg);
  const segOf = (id: string) => segments.find((s) => String(s.id) === id);
  const autosave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  /** Sends what was typed to the project, as one change. */
  const send = () => {
    clearTimeout(autosave.current);
    const changed: { id: string | number; text: string }[] = [];
    for (const [id, draft] of drafts.current) {
      if (!draft.dirty) continue;
      const seg = segOf(id);
      if (!seg || draft.text === savedOf(seg)) drafts.current.delete(id);
      else {
        draft.dirty = false;
        changed.push({ id: seg.id, text: draft.text });
      }
    }
    if (changed.length > 0) onUpdateLines(changed);
  };

  const dubLine = (id: string) => hostRef.current?.querySelector<HTMLElement>(`[data-dub-cue="${CSS.escape(id)}"]`) ?? null;
  const fieldOf = (id: string) => {
    const el = dubLine(id);
    return el && hostRef.current ? lineField(hostRef.current, el) : null;
  };
  // What each line said when it was last drawn, to see what a change from outside changed.
  const drawn = useRef(new Map<string, string>());
  const lastSelection = useRef<ScriptSelection | null>(null);
  // An undo or redo was asked for: the caret goes to what it brings back.
  const undoAt = useRef(0);

  const draft = (id: string, text: string) => {
    drafts.current.set(id, { text, dirty: true });
    drawn.current.set(id, text);
  };
  const saveSoon = () => {
    clearTimeout(autosave.current);
    autosave.current = setTimeout(() => latest.current.send(), SAVE_AFTER_MS);
  };

  /** One line's new text, from phonetic typing. A spelling that lands after its line was left is saved at once. */
  const typed = (id: string) => (raw: string) => {
    const el = dubLine(id);
    const text = asOneLine(raw);
    if (el) writeLine(el, text);
    draft(id, text);
    redraw();
    if (caretRef.current === id) saveSoon();
    else latest.current.send();
  };

  /**
   * Makes a change to the script and selects what it leaves selected. Typing
   * is saved when it rests; a `step` (cut, paste, move) is a change of its own
   * to undo, after whatever was typed before it.
   */
  const apply = (edit: ScriptEdit | null, how: 'typing' | 'step') => {
    const host = hostRef.current;
    if (!edit || !host) return;
    if (how === 'step') {
      phonetic.dismiss();
      send();
    }
    const els = scriptLines(host);
    lines.forEach((seg, i) => {
      if (edit.texts[i] === textNow(seg)) return;
      draft(String(seg.id), edit.texts[i]);
      if (els[i]) writeLine(els[i], edit.texts[i]);
    });
    writeSelection(host, edit.range, els);
    if (how === 'step') send();
    else saveSoon();
    redraw();
  };
  const texts = () => lines.map(textNow);
  const selection = () => (hostRef.current ? readSelection(hostRef.current) : null);
  const sameVoice = (first: number, last: number) => lines.slice(first, last + 1).every((seg) => (seg.speaker || '') === (lines[first].speaker || ''));

  /** A line the caret has left: its last word is spelled, the space after it dropped. */
  const finishLine = (id: string | null) => {
    phonetic.leave();
    const seg = id ? segOf(id) : undefined;
    if (!id || !seg) return;
    const text = textNow(seg);
    if (drafts.current.has(id) && /\s$/.test(text)) {
      const el = dubLine(id);
      if (el) writeLine(el, text.trimEnd());
      draft(id, text.trimEnd());
    }
  };

  /** Follows the caret from line to line. */
  const onCaret = () => {
    const host = hostRef.current;
    if (!host || document.activeElement !== host) return;
    const range = selection();
    if (!range) return;
    lastSelection.current = range;
    const seg = lines[range.from.line];
    if (!isCaret(range) || !seg || String(seg.id) === caretRef.current) return;
    const left = caretRef.current;
    moveCaretTo(String(seg.id));
    finishLine(left);
    send();
    // While nothing plays, the player moves to the line clicked into: its original is highlighted
    // beside it, and play starts there. Playing on is never interrupted.
    if (!isPlaying && seg.id !== activeSegmentId) onSeek(seg.startTime);
  };

  const onBlur = () => {
    // Another window came to the front: the caret is still here, and typing goes on after it.
    if (document.activeElement === hostRef.current) {
      send();
      return;
    }
    const left = caretRef.current;
    moveCaretTo(null);
    finishLine(left);
    send();
  };

  /** Text the page took by itself (an input method, dictation, an extension) is read back from it. */
  const readBack = () => {
    const host = hostRef.current;
    if (!host) return;
    const els = scriptLines(host);
    if (els.length !== lines.length) {
      setEpoch((n) => n + 1);
      return;
    }
    let changed = false;
    lines.forEach((seg, i) => {
      const text = lineText(els[i]);
      if (text === textNow(seg)) return;
      draft(String(seg.id), text);
      changed = true;
    });
    if (!changed) return;
    saveSoon();
    redraw();
  };

  /** Every key that writes or deletes comes here before the page acts on it. */
  const onBeforeInput = (e: InputEvent) => {
    // An input method writes by itself; the page is read when it does.
    if (e.isComposing || /Composition/.test(e.inputType)) return;
    e.preventDefault();
    const range = selection();
    if (!range) return;
    if (/^insert(Text|ReplacementText)$/.test(e.inputType)) {
      const text = asOneLine(e.data ?? e.dataTransfer?.getData('text/plain') ?? '');
      if (text) apply(replaceScriptRange(texts(), range, text), range.from.line === range.to.line ? 'typing' : 'step');
      return;
    }
    if (!/^delete/.test(e.inputType) || e.inputType === 'deleteByDrag') return;
    if (!isCaret(range)) {
      apply(replaceScriptRange(texts(), range, ''), range.from.line === range.to.line ? 'typing' : 'step');
      return;
    }
    const back = /Backward/.test(e.inputType);
    const reach = /Line/.test(e.inputType)
      ? back
        ? { from: { line: range.from.line, at: 0 }, to: range.to }
        : { from: range.from, to: { line: range.to.line, at: texts()[range.to.line].length } }
      : deleteReach(texts(), range.from, back, /Word/.test(e.inputType));
    if (isCaret(reach)) writeSelection(hostRef.current!, reach);
    else apply(replaceScriptRange(texts(), reach, ''), 'typing');
  };

  const [note, setNote] = useState<string | null>(null);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const showNote = (text: string) => {
    setNote(text);
    clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(null), 4000);
  };

  // What the listeners and the unmount need, as it is now.
  const latest = useRef({ send, onCaret, onBeforeInput });
  latest.current = { send, onCaret, onBeforeInput };
  useEffect(() => {
    const onSelection = () => latest.current.onCaret();
    document.addEventListener('selectionchange', onSelection);
    return () => {
      document.removeEventListener('selectionchange', onSelection);
      clearTimeout(noteTimer.current);
      latest.current.send();
    };
  }, []);
  useEffect(() => {
    // React's own onBeforeInput is another event: this one can be stopped and says what the key does.
    const host = hostRef.current;
    if (!host) return;
    const before = (e: InputEvent) => latest.current.onBeforeInput(e);
    host.addEventListener('beforeinput', before);
    return () => host.removeEventListener('beforeinput', before);
  }, [epoch]);

  // A change from outside took the caret's place in the page away: it goes back, or after an undo to what came back.
  useLayoutEffect(() => {
    const was = drawn.current;
    const now = new Map(lines.map((seg) => [String(seg.id), textNow(seg)] as const));
    drawn.current = now;
    const host = hostRef.current;
    if (!host || document.activeElement !== host || !lastSelection.current) return;
    const changed = lines.map((seg, i) => ({ i, id: String(seg.id) })).filter(({ id }) => was.has(id) && was.get(id) !== now.get(id));
    if (changed.length === 0) return;
    if (Date.now() - undoAt.current > 5000) {
      writeSelection(host, lastSelection.current);
      return;
    }
    const { i, id } = changed[changed.length - 1];
    const before = was.get(id)!;
    const after = now.get(id)!;
    let same = 0;
    while (same < Math.min(before.length, after.length) && before[before.length - 1 - same] === after[after.length - 1 - same]) same++;
    writeSelection(host, caretAt(i, after.length - same));
  });

  /** The lines selected, or the caret's, change places with the one above or below. */
  const moveLines = (by: 1 | -1, range = selection()) => {
    if (!range) return;
    const all = texts();
    const [first, last] = wholeLinesOf(all, range) ?? [range.from.line, range.to.line];
    const other = by < 0 ? first - 1 : last + 1;
    if (!lines[other]) return;
    if (!sameVoice(Math.min(first, other), Math.max(last, other))) {
      showNote("The next line is another speaker's, so this one stays with its own voice.");
      return;
    }
    const moved = moveScriptLines(all, first, last, by < 0 ? other : other + 1);
    // One line keeps its caret where it was in the words.
    if (moved && isCaret(range)) moved.range = caretAt(moved.range.from.line, range.from.at);
    apply(moved, 'step');
  };

  // What was last copied or cut here: whether it was whole words, and the lines a cut left empty.
  const copied = useRef<{ text: string; words: boolean; cut: { id: string; text: string }[] | null } | null>(null);
  const copyText = (range: ScriptRange) => {
    const ends = new Set(shown.map((p) => String(p.cues[p.cues.length - 1].id)));
    return textOfRange(texts(), range, (line) => ends.has(String(lines[line].id)));
  };
  const onCopy = (e: React.ClipboardEvent, cut: boolean) => {
    const range = selection();
    e.preventDefault();
    if (!range || isCaret(range)) return;
    const all = texts();
    const text = copyText(range);
    e.clipboardData.setData('text/plain', text);
    const whole = cut ? wholeLinesOf(all, range) : null;
    copied.current = {
      text,
      words: isWholeWords(all, range),
      cut: whole && lines.slice(whole[0], whole[1] + 1).map((seg, i) => ({ id: String(seg.id), text: all[whole[0] + i] })),
    };
    if (cut) apply(cutScriptRange(all, range), 'step');
  };
  const paste = (text: string, range = selection()) => {
    if (!text || !range) return;
    const all = texts();
    // Clipboards may change line ends.
    const own = copied.current && copied.current.text.replace(/\s+/g, ' ') === text.replace(/\s+/g, ' ') ? copied.current : null;
    // Whole lines cut here and pasted between two others change places with those they pass, as when dragged.
    const gap = own?.cut && isCaret(range) ? lineGapAt(all, range.from) : null;
    if (own?.cut && gap !== null) {
      const first = lines.findIndex((seg) => String(seg.id) === own.cut![0].id);
      const last = first + own.cut.length - 1;
      const stillEmpty = first >= 0 && own.cut.every((c, i) => lines[first + i] && String(lines[first + i].id) === c.id && !all[first + i].trim());
      if (stillEmpty && sameVoice(Math.min(gap, first), Math.max(gap - 1, last))) {
        const back = all.map((t, i) => (i >= first && i <= last ? own.cut![i - first].text : t));
        const moved = moveScriptLines(back, first, last, gap);
        const end = moved ? moved.range.to : { line: last, at: back[last].length };
        copied.current = { ...own, cut: null };
        apply({ texts: moved?.texts ?? back, range: { from: end, to: end } }, 'step');
        return;
      }
    }
    apply(pasteScript(all, range, text, { words: own?.words, spread: distributeLineText }), 'step');
  };

  // Dragging what is selected moves it; with Ctrl (Alt on a Mac) it is copied.
  const dragged = useRef<ScriptRange | null>(null);
  const onDrop = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    const from = dragged.current;
    dragged.current = null;
    const to = hostRef.current && pointUnder(hostRef.current, e.clientX, e.clientY);
    if (!to) return;
    const all = texts();
    const here = { from: to, to };
    if (!from) apply(pasteScript(all, here, e.dataTransfer.getData('text/plain')), 'step');
    else if (e.ctrlKey || e.altKey) apply(pasteScript(all, here, textOfRange(all, from), { words: isWholeWords(all, from) }), 'step');
    else apply(moveScriptRange(all, from, to, sameVoice), 'step');
  };

  /** Plays from a line to the end of its paragraph. */
  const playFrom = (seg: AudioSegment) => {
    const passage = passages.find((p) => p.cues.some((c) => c.id === seg.id));
    onPlayPassage(seg.startTime, passage ? passage.cues[passage.cues.length - 1].endTime : seg.endTime);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    let range = selection();
    const seg = range ? lines[range.from.line] : undefined;
    if (!range || !seg) return;
    const id = String(seg.id);
    const ctrl = e.ctrlKey || e.metaKey;
    // Ctrl+Space plays and pauses without leaving the line, so it can be heard while it is typed:
    // from this line's start (to its paragraph's end), or on from where it was paused inside this line.
    if (e.key === ' ' && ctrl && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      phonetic.dismiss();
      if (isPlaying || seg.id === activeSegmentId) onTogglePlay();
      else playFrom(seg);
      return;
    }
    if (e.altKey && e.shiftKey && !ctrl && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      e.stopPropagation();
      moveLines(e.key === 'ArrowUp' ? -1 : 1);
      return;
    }
    // A letter over a selection takes its place. An input method and phonetic typing both write at a
    // caret in one line, so the selection goes first.
    const writes = e.keyCode === 229 || (phonetic.enabled && e.key.length === 1 && !ctrl && !e.altKey);
    if (writes && !isCaret(range)) {
      apply(replaceScriptRange(texts(), range, ''), range.from.line === range.to.line ? 'typing' : 'step');
      range = { ...range, to: range.from };
    }
    const field = fieldOf(id);
    if (field && isCaret(range) && phonetic.onKeyDown(e, typed(id), field)) return;
    if (ctrl && !e.altKey && /^[zy]$/i.test(e.key)) {
      // Typing not saved yet is saved, so it is the first thing undone; the page's own keys do the rest.
      flushSync(send);
      undoAt.current = Date.now();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      hostRef.current?.blur();
      return;
    }
    if (e.key === 'Enter') {
      // A cue is one line: Enter goes on to the next one.
      e.preventDefault();
      if (hostRef.current && lines[range.to.line + 1]) writeSelection(hostRef.current, caretAt(range.to.line + 1, 0));
    }
  };

  /** Turns the English letters left in a line into the script. */
  const convertLine = async (seg: AudioSegment) => {
    const before = textNow(seg);
    let text: string;
    try {
      text = await transliterateTextSmart(before, targetLanguage);
    } catch {
      text = transliterateWordOffline(before, targetLanguage);
    }
    // Typing on while it converted keeps what was typed.
    if (lineText(dubLine(String(seg.id)) ?? document.createElement('span')) !== before) return;
    typed(String(seg.id))(text);
    latest.current.send();
  };

  const [menu, setMenu] = useState<{ x: number; y: number; range: ScriptSelection } | null>(null);
  const menuGroups = ({ range }: { range: ScriptSelection }): MenuItem[][] => {
    const seg = lines[range.from.line];
    const none = isCaret(range);
    const at = (does: () => void) => () => {
      if (hostRef.current) writeSelection(hostRef.current, range);
      does();
    };
    const many = range.to.line > range.from.line;
    return [
      [
        { label: 'Cut', icon: Scissors, shortcut: 'Ctrl X', disabled: none, on: at(() => document.execCommand('cut')) },
        { label: 'Copy', icon: Copy, shortcut: 'Ctrl C', disabled: none, on: at(() => document.execCommand('copy')) },
        {
          label: 'Paste',
          icon: ClipboardPaste,
          shortcut: 'Ctrl V',
          on: at(() => {
            navigator.clipboard.readText().then(
              (text) => paste(text, range),
              () => showNote('Press Ctrl+V to paste.')
            );
          }),
        },
        {
          label: 'Select all',
          icon: TextSelect,
          shortcut: 'Ctrl A',
          on: () => {
            const all = texts();
            if (hostRef.current) writeSelection(hostRef.current, { from: { line: 0, at: 0 }, to: { line: all.length - 1, at: all[all.length - 1].length } });
          },
        },
      ],
      [
        { label: many ? 'Move lines up' : 'Move line up', icon: ArrowUp, shortcut: 'Alt Shift ↑', disabled: range.from.line === 0, on: at(() => moveLines(-1, range)) },
        { label: many ? 'Move lines down' : 'Move line down', icon: ArrowDown, shortcut: 'Alt Shift ↓', disabled: range.to.line === lines.length - 1, on: at(() => moveLines(1, range)) },
      ],
      [
        { label: 'Play from this line', icon: Play, shortcut: 'Ctrl Space', on: at(() => playFrom(seg)) },
        ...(phonetic.enabled && /[a-zA-Z]{2,}/.test(textNow(seg)) ? [{ label: `English letters to ${targetLanguage}`, icon: Languages, on: at(() => void convertLine(seg)) }] : []),
        ...(onOpenKeyboard ? [{ label: 'On-screen keyboard', icon: Keyboard, on: () => onOpenKeyboard(seg) }] : []),
      ],
    ];
  };

  // The line last highlighted, by playback, a click in the original or typing: a paragraph's play
  // button plays on from it. A paragraph heard to its end forgets it, so the next play starts the paragraph over.
  const resumeRef = useRef<string | null>(null);
  const wasPlaying = useRef(isPlaying);
  useEffect(() => {
    if (activeSegmentId != null) resumeRef.current = String(activeSegmentId);
  }, [activeSegmentId]);
  useEffect(() => {
    if (caretId) resumeRef.current = caretId;
  }, [caretId]);
  useEffect(() => {
    if (wasPlaying.current && !isPlaying) {
      const p = passages.find((q) => q.cues.some((c) => String(c.id) === resumeRef.current));
      if (p && String(p.cues[p.cues.length - 1].id) === resumeRef.current && activeSegmentId == null) resumeRef.current = null;
    }
    wasPlaying.current = isPlaying;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying]);
  /** Plays a paragraph from the line last highlighted in it, or from its start. */
  const playParagraph = (cues: AudioSegment[]) => {
    const from = cues.find((c) => String(c.id) === resumeRef.current) ?? cues[0];
    onPlayPassage(from.startTime, cues[cues.length - 1].endTime);
  };

  // Follow playback to the paragraph being heard, but never while someone is typing.
  const activeKey = useMemo(
    () => passages.find((p) => p.cues.some((seg) => seg.id === activeSegmentId))?.key ?? null,
    [passages, activeSegmentId]
  );
  useEffect(() => {
    if (!isPlaying || activeSegmentId == null || caretId) return;
    // Paragraphs run for minutes, so it is the line being heard that is kept in view, not the row.
    scrollWithin(rootRef.current?.querySelector(`[data-src-cue="${CSS.escape(String(activeSegmentId))}"]`), 'nearest', true);
  }, [activeSegmentId, isPlaying, caretId]);

  /** Where the speaker changes inside a paragraph, their name before their first line. */
  const speakerMark = (cues: AudioSegment[], i: number) =>
    multiSpeaker && cues[i].speaker && (i === 0 || (cues[i - 1].speaker || '') !== cues[i].speaker) ? (
      <span contentEditable={false} className="mr-1 select-none rounded bg-slate-800/80 px-1 py-px text-[10.5px] font-semibold text-slate-400">
        {cues[i].speaker}
      </span>
    ) : null;

  /** The original as running text: each cue's line flows on from the last, the one being heard washed. */
  const sourceParagraph = (cues: AudioSegment[]) => (
    <div className={cellText} lang={sourceLanguage || undefined}>
      {cues.map((seg, i) => (
        <React.Fragment key={String(seg.id)}>
          {i > 0 && ' '}
          {speakerMark(cues, i)}
          <span
            data-src-cue={String(seg.id)}
            onClick={() => window.getSelection()?.isCollapsed && onSeek(seg.startTime)}
            className={`rounded-sm [box-decoration-break:clone] cursor-default transition-colors duration-[450ms] motion-reduce:transition-none ${
              seg.id === activeSegmentId
                ? `${PLAYING_WASH} text-white shadow-[inset_0_-2px_0_rgb(252_211_77/0.7)]`
                : caretId === String(seg.id)
                  ? 'bg-indigo-400/[0.18] text-white shadow-[inset_0_-2px_0_rgb(165_180_252/0.8)]'
                  : 'hover:bg-white/[0.06] hover:text-slate-100'
            }`}
            title={`${formatTime(seg.startTime)} · play from here`}
          >
            {asLine(getSourceText(seg))}
          </span>
        </React.Fragment>
      ))}
    </div>
  );

  const markClass = (p: LinePacing) => (p.level === 'fast' ? 'bg-rose-500/25' : p.level === 'tight' ? 'bg-amber-400/15' : '');

  /** The dub as running text; the box around the column takes the typing. */
  const dubParagraph = (cues: AudioSegment[], paces: LinePacing[]) =>
    cues.map((seg, i) => {
      const id = String(seg.id);
      const typing = caretId === id;
      const text = textNow(seg);
      return (
        <React.Fragment key={id}>
          {i > 0 && ' '}
          {speakerMark(cues, i)}
          <DubLine
            cueId={id}
            text={text}
            title={`${formatTime(seg.startTime)}–${formatTime(seg.endTime)}`}
            className={`rounded-sm [box-decoration-break:clone] transition-colors duration-[450ms] motion-reduce:transition-none ${
              text ? '' : 'inline-block min-w-[3ch] border-b border-dashed border-slate-600'
            } ${markClass(paces[i])} ${
              seg.id === activeSegmentId && !typing
                ? `${PLAYING_WASH} text-white shadow-[inset_0_-2px_0_rgb(252_211_77/0.7)]`
                : typing
                  ? 'bg-indigo-400/[0.10] text-white'
                  : 'hover:bg-white/[0.04]'
            }`}
          />
        </React.Fragment>
      );
    });

  const pacesOf = new Map(shown.map((p) => [p.key, p.cues.map((seg) => (getPacing ? getPacing(seg, textNow(seg)) : NO_PACE))] as const));
  const rows = Math.max(1, shown.length);
  const head = `border-b border-slate-700/70 bg-slate-950/60 py-2 text-left text-[11px] font-semibold text-slate-400 ${narrow ? 'px-2' : 'px-3'}`;
  const cell = (n: number, key: string) => `${n > 0 ? 'border-t border-slate-700/70' : ''} ${key === activeKey ? 'bg-indigo-500/[0.06]' : ''}`;
  // Each text column is one box over all the rows (so a selection runs down it), its paragraphs on the table's own rows.
  const column = (n: number): React.CSSProperties => ({ gridColumn: n, gridRow: `2 / span ${rows}`, gridTemplateRows: 'subgrid' });

  return (
    <div ref={rootRef}>
      <div className={narrow ? 'p-2' : 'p-3 sm:p-4'}>
        <div
          className="grid border border-slate-700/70 text-slate-200"
          style={{
            fontSize: `${fontSize}px`,
            gridTemplateColumns: `${narrow ? '2.6rem' : '5.5rem'} minmax(0, 1fr) minmax(0, 1fr)`,
            gridTemplateRows: `auto repeat(${rows}, auto)`,
          }}
        >
          <div className={head}>{narrow ? '¶' : 'Paragraph'}</div>
          <div className={`${head} border-l`}>{sourceLanguage || 'Original'}</div>
          <div className={`${head} border-l`}>{targetLanguage || 'Dub script'}</div>

          {shown.map(({ key, index, cues }, n) => {
            const paces = pacesOf.get(key)!;
            const count = (level: LinePacing['level']) =>
              new Set(paces.map((p, i) => (p.level === level ? p.lineKey ?? `cue-${i}` : null)).filter(Boolean)).size;
            const fast = count('fast');
            const tight = count('tight');
            const start = cues[0].startTime;
            const end = cues[cues.length - 1].endTime;
            const playingHere = key === activeKey && isPlaying;
            return (
              <div
                key={key}
                data-passage={key}
                className={`py-2.5 text-[11px] text-slate-500 ${narrow ? 'px-1' : 'px-3'} ${cell(n, key)}`}
                style={{ gridColumn: 1, gridRow: n + 2 }}
              >
                <div className="sticky top-2">
                  <div className={`flex items-center gap-1 ${narrow ? 'flex-col' : 'justify-between'}`}>
                    <span className="text-[13px] font-semibold text-slate-200">{index + 1}</span>
                    <button
                      type="button"
                      onClick={() => (playingHere ? onTogglePlay() : playParagraph(cues))}
                      aria-label={playingHere ? `Pause paragraph ${index + 1}` : `Play paragraph ${index + 1}`}
                      title={playingHere ? 'Pause' : 'Play this paragraph from the line last highlighted in it'}
                      className={`w-7 h-7 rounded-full border flex items-center justify-center transition-colors cursor-default ${
                        playingHere
                          ? 'border-slate-300 bg-slate-100 text-slate-900'
                          : 'border-slate-700 text-slate-300 hover:border-slate-400 hover:text-white'
                      }`}
                    >
                      {playingHere ? <Pause className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current ml-px" />}
                    </button>
                  </div>
                  {!narrow && (
                    <>
                      <button
                        type="button"
                        onClick={() => onSeek(start)}
                        className="mt-1 block text-left font-mono tabular-nums leading-relaxed hover:text-indigo-300 cursor-default"
                        title="Go to the start of this paragraph"
                      >
                        {formatTime(start)}
                        <br />
                        {formatTime(end)}
                      </button>
                      <div className="mt-1">{formatLength(Math.max(0, end - start))}</div>
                      <div className="mt-0.5">
                        {cues.length} {cues.length === 1 ? 'line' : 'lines'}
                      </div>
                      {fast > 0 && <div className="mt-1 text-rose-300">{fast} {fastLabel}</div>}
                      {tight > 0 && <div className="mt-0.5 text-amber-300/90">{tight} tight</div>}
                    </>
                  )}
                  {narrow && (fast > 0 || tight > 0) && (
                    <div className="mt-1 flex flex-col items-center gap-0.5" title={[fast > 0 && `${fast} ${fastLabel}`, tight > 0 && `${tight} tight`].filter(Boolean).join(' · ')}>
                      {fast > 0 && <span className="text-rose-300">{fast}</span>}
                      {tight > 0 && <span className="text-amber-300/90">{tight}</span>}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          <div className="grid border-l border-slate-700/70 text-slate-400" style={column(2)}>
            {shown.map(({ key, cues }, n) => (
              <div key={key} className={cell(n, key)}>
                {sourceParagraph(cues)}
              </div>
            ))}
          </div>

          <div
            key={epoch}
            ref={hostRef}
            data-dub-script
            data-review-text
            contentEditable="plaintext-only"
            suppressContentEditableWarning
            spellCheck={false}
            role="textbox"
            aria-multiline="true"
            aria-label={`${targetLanguage || 'Dub'} script`}
            lang={targetLanguage || undefined}
            className="grid border-l border-slate-700/70 text-slate-100 whitespace-pre-wrap outline-none caret-indigo-300 cursor-text"
            style={column(3)}
            // Focus without a new selection (a click on the same spot) still opens the line.
            onFocus={() => setTimeout(() => latest.current.onCaret(), 0)}
            onBlur={onBlur}
            onInput={readBack}
            onKeyDown={onKeyDown}
            onKeyUp={(e) => {
              const field = caretRef.current ? fieldOf(caretRef.current) : null;
              if (field) phonetic.onKeyUp(e, field);
            }}
            onCopy={(e) => onCopy(e, false)}
            onCut={(e) => onCopy(e, true)}
            onPaste={(e) => {
              e.preventDefault();
              paste(e.clipboardData.getData('text/plain'));
            }}
            onDragStart={() => {
              const range = selection();
              dragged.current = range && !isCaret(range) ? range : null;
            }}
            onDragEnd={() => (dragged.current = null)}
            onDrop={onDrop}
            onContextMenu={(e) => {
              const range = selection();
              if (!range) return;
              e.preventDefault();
              phonetic.dismiss();
              setMenu({ x: e.clientX, y: e.clientY, range });
            }}
          >
            {shown.map(({ key, cues }, n) => (
              <div key={key} className={`${cell(n, key)} ${cellText}`}>
                {dubParagraph(cues, pacesOf.get(key)!)}
              </div>
            ))}
          </div>
        </div>
      </div>

      {menu && lines[menu.range.to.line] && (
        <PopupMenu
          x={menu.x}
          y={menu.y}
          title={menu.range.to.line > menu.range.from.line ? `${menu.range.to.line - menu.range.from.line + 1} lines` : `Line at ${formatTime(lines[menu.range.from.line].startTime)}`}
          label="Script menu"
          groups={menuGroups(menu)}
          onClose={() => setMenu(null)}
        />
      )}

      {note && (
        <div className="sticky bottom-3 z-10 flex justify-center pointer-events-none">
          <div role="status" className="rounded-lg border border-edge bg-slate-950 px-3 py-1.5 text-[12px] text-slate-200 shadow-lg shadow-black/40">
            {note}
          </div>
        </div>
      )}

      {/* Suggestions for the Roman word at the caret */}
      {phonetic.popup && caretId && (
        <div
          role="listbox"
          aria-label={`Spellings of ${phonetic.popup.word}`}
          className="fixed z-50 min-w-[12rem] max-w-[22rem] rounded-xl border border-slate-700 bg-slate-950 p-1.5 shadow-2xl shadow-black/60"
          style={{ left: Math.min(phonetic.popup.x - 8, window.innerWidth - 360), top: phonetic.popup.y + 4 }}
        >
          <div className="px-1 pb-1 font-mono text-[11px] text-slate-500">{phonetic.popup.word}</div>
          <div className="flex flex-wrap gap-1" lang={targetLanguage || undefined}>
            {phonetic.popup.suggestions.map((s, i) => (
              <button
                key={`${i}-${s}`}
                type="button"
                role="option"
                aria-selected={i === phonetic.popup!.selected}
                onMouseDown={(e) => {
                  e.preventDefault();
                  const field = fieldOf(caretId);
                  if (field) phonetic.pick(field, typed(caretId), i);
                }}
                className={`flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[15px] cursor-default ${
                  i === phonetic.popup!.selected ? 'bg-indigo-500/25 text-white' : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <span className="font-mono text-[10px] text-slate-500">{i + 1}</span>
                {s}
              </button>
            ))}
          </div>
          <div className="mt-1.5 flex gap-3 border-t border-edge px-1 pt-1 text-[10.5px] text-slate-500">
            <span>Space use</span>
            <span>1–{phonetic.popup.suggestions.length} pick</span>
            <span>Esc keep English</span>
          </div>
        </div>
      )}
    </div>
  );
}

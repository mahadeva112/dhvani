import type { PhoneticField } from './usePhoneticTyping';
import type { ScriptPoint, ScriptRange } from '../../services/scriptEditing';

/**
 * The Script view's dub column on the page: one editable box (`data-dub-script`)
 * holding every line as a span (`data-dub-cue`). Here places in the page are
 * turned into places in the script (which line, how many characters in) and back.
 */

/** Stands in an empty line, so the caret can be put in it and an input method can type there. */
const HOLDER = '\u200B';

export const scriptLines = (host: HTMLElement) => Array.from(host.querySelectorAll<HTMLElement>('[data-dub-cue]'));

const plain = (raw: string) => raw.replace(/\u200B/g, '').replace(/\u00A0/g, ' ');

/** What a line says, as it stands on the page. */
export const lineText = (el: HTMLElement) => plain(el.textContent || '');

/** Writes a line, touching the page only when it says something else (a caret in it would be lost). */
export const writeLine = (el: HTMLElement, text: string) => {
  if (lineText(el) !== text || !el.firstChild) el.textContent = text || HOLDER;
};

/** The text node and offset `at` characters into a line. */
const domPoint = (el: HTMLElement, at: number): [Node, number] => {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let left = at;
  let last: Text | null = null;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const length = plain(node.data).length;
    if (left <= length) {
      let n = 0;
      for (let seen = 0; n < node.length && (seen < left || node.data[n] === HOLDER); n++) if (node.data[n] !== HOLDER) seen++;
      return [node, n];
    }
    left -= length;
    last = node;
  }
  return last ? [last, last.length] : [el, 0];
};

/** The place in the script of a place in the page; between two lines, the nearer edge of one of them. */
const pointOf = (lines: HTMLElement[], node: Node, offset: number): ScriptPoint | null => {
  if (lines.length === 0) return null;
  const range = document.createRange();
  const side = (el: HTMLElement) => {
    range.selectNodeContents(el);
    return range.comparePoint(node, offset);
  };
  // The first line that doesn't end before the place.
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (side(lines[mid]) > 0) low = mid + 1;
    else high = mid;
  }
  const next = lines[low];
  if (next && side(next) === 0) {
    range.selectNodeContents(next);
    range.setEnd(node, offset);
    return { line: low, at: plain(range.toString()).length };
  }
  const prev = lines[low - 1];
  const endOfPrev = () => ({ line: low - 1, at: lineText(prev).length });
  if (!prev) return { line: 0, at: 0 };
  if (!next) return endOfPrev();
  // Past the space between two lines is the next one's start.
  if (node.nodeType === Node.TEXT_NODE && offset > 0) return { line: low, at: 0 };
  if (prev.parentElement !== next.parentElement && next.parentElement?.contains(node)) return { line: low, at: 0 };
  return endOfPrev();
};

export interface ScriptSelection extends ScriptRange {
  /** Selected from its end to its start: the caret is at `from`. */
  backward: boolean;
}

/** What is selected in the script; null when the selection is elsewhere on the page. */
export const readSelection = (host: HTMLElement, lines = scriptLines(host)): ScriptSelection | null => {
  const sel = window.getSelection();
  if (!sel?.anchorNode || !sel.focusNode || !host.contains(sel.anchorNode) || !host.contains(sel.focusNode)) return null;
  const anchor = pointOf(lines, sel.anchorNode, sel.anchorOffset);
  const focus = sel.isCollapsed ? anchor : pointOf(lines, sel.focusNode, sel.focusOffset);
  if (!anchor || !focus) return null;
  const backward = anchor.line - focus.line || anchor.at - focus.at;
  return backward > 0 ? { from: focus, to: anchor, backward: true } : { from: anchor, to: focus, backward: false };
};

/** Selects a range of the script, a place past a line's end being its end. */
export const writeSelection = (host: HTMLElement, range: ScriptRange & { backward?: boolean }, lines = scriptLines(host)) => {
  const from = lines[range.from.line];
  const to = lines[range.to.line];
  if (!from || !to) return;
  if (document.activeElement !== host) host.focus({ preventScroll: true });
  const start = domPoint(from, range.from.at);
  const end = domPoint(to, range.to.at);
  const [a, b] = range.backward ? [end, start] : [start, end];
  window.getSelection()?.setBaseAndExtent(a[0], a[1], b[0], b[1]);
};

/** The place in the script under the pointer. */
export const pointUnder = (host: HTMLElement, x: number, y: number): ScriptPoint | null => {
  const at = document.caretPositionFromPoint?.(x, y);
  const found = at ? { node: at.offsetNode, offset: at.offset } : null;
  const old = found ? null : document.caretRangeFromPoint?.(x, y);
  const node = found?.node ?? old?.startContainer;
  if (!node || !host.contains(node)) return null;
  return pointOf(scriptLines(host), node, found?.offset ?? old!.startOffset);
};

/** Puts the caret at the start of a line, from outside the view. */
export const openScriptLine = (line: HTMLElement) => {
  const host = line.closest<HTMLElement>('[data-dub-script]');
  if (!host) return;
  const n = scriptLines(host).indexOf(line);
  writeSelection(host, { from: { line: n, at: 0 }, to: { line: n, at: 0 } });
};

const fields = new WeakMap<HTMLElement, PhoneticField>();

/** One line seen as a text box, for phonetic typing. One object per line, so it can tell them apart. */
export const lineField = (host: HTMLElement, el: HTMLElement): PhoneticField => {
  const known = fields.get(el);
  if (known) return known;
  const selected = () => {
    const lines = scriptLines(host);
    const range = readSelection(host, lines);
    const n = lines.indexOf(el);
    return range && range.from.line === n && range.to.line === n ? range : null;
  };
  const field: PhoneticField = {
    element: host,
    get value() {
      return lineText(el);
    },
    get selectionStart() {
      return selected()?.from.at ?? lineText(el).length;
    },
    get selectionEnd() {
      return selected()?.to.at ?? lineText(el).length;
    },
    setSelectionRange(start, end) {
      const line = scriptLines(host).indexOf(el);
      if (line >= 0) writeSelection(host, { from: { line, at: start }, to: { line, at: end } });
    },
    focus() {
      host.focus({ preventScroll: true });
    },
    holdsCaret: () => document.activeElement === host && selected() !== null,
    caretPoint() {
      const range = document.createRange();
      range.setStart(...domPoint(el, selected()?.to.at ?? lineText(el).length));
      const rects = range.getClientRects();
      const box = rects.length ? rects[rects.length - 1] : el.getBoundingClientRect();
      return { x: box.left, y: box.bottom };
    },
  };
  fields.set(el, field);
  return field;
};

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AArrowDown, AArrowUp, Maximize2, PencilLine, Search, X } from 'lucide-react';
import { PhoneticTextarea } from '../review/PhoneticTextarea';
import { PageScrollLock } from '../usePageScrollLock';
import { SpeakerName } from '../SpeakerName';

/** One dub line where Sync placed it: on the dub's clock. */
export interface TurboScriptLine {
  key: string;
  start: number;
  end: number;
  /** The dub's words. */
  target: string;
  /** What was said in the original. */
  source: string;
  speaker?: string;
}

/** The panels Turbo's interface row opens on the left of Video edit. */
export type TurboPane = 'media' | 'effects' | 'script' | 'voices' | 'dub' | 'deliver';

/** One line a row with its time, or the app's Script view: long paragraphs, the original beside the dub. */
export type TurboScriptView = 'cue' | 'script';

/** Where the line tools go: beside the words (small icons, so the words never move), or under them (wordings to pick). */
export type TurboLineToolsPlace = 'side' | 'below';

const clock = (t: number) => {
  const s = Math.max(0, t);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`;
};

const VIEW_KEY = { panel: 'dhvani_turbo_script_view', window: 'dhvani_turbo_script_window_view' } as const;
const SIZE_KEY = 'dhvani_turbo_script_window_size';
/** The script's text size, its own in the panel and in the big window. */
const FONT_KEY = { panel: 'dhvani_turbo_script_font', window: 'dhvani_turbo_script_window_font' } as const;
const FONT_DEFAULT = { panel: 13, window: 15 } as const;
const FONT_MIN = 11;
const FONT_MAX = 24;
const loadFont = (layout: Layout): number => {
  try {
    const kept = Number(localStorage.getItem(FONT_KEY[layout]));
    if (kept >= FONT_MIN && kept <= FONT_MAX) return kept;
  } catch {
    // The size it opens at.
  }
  return FONT_DEFAULT[layout];
};
const loadView = (layout: Layout): TurboScriptView => {
  try {
    return localStorage.getItem(VIEW_KEY[layout]) === 'script' ? 'script' : 'cue';
  } catch {
    return 'cue';
  }
};

export type TurboScriptLayout = 'panel' | 'window';
type Layout = TurboScriptLayout;

/** Whether the caret is on the first and on the last row of a box of wrapped words. */
const caretRows = (el: HTMLTextAreaElement) => {
  const cs = getComputedStyle(el);
  const probe = document.createElement('div');
  probe.style.cssText = `position:absolute;visibility:hidden;left:-9999px;top:0;width:${el.clientWidth}px;white-space:pre-wrap;overflow-wrap:break-word;word-break:${cs.wordBreak};font:${cs.font};letter-spacing:${cs.letterSpacing};line-height:${cs.lineHeight};padding:0;border:0;`;
  document.body.appendChild(probe);
  const height = (text: string) => {
    probe.textContent = `${text}​`;
    return probe.getBoundingClientRect().height;
  };
  const row = height('');
  const upTo = height(el.value.slice(0, el.selectionStart));
  const all = height(el.value);
  probe.remove();
  return { first: upTo < row * 1.5, last: upTo > all - row * 0.5 };
};

/** A mousedown in the line tools keeps the words being typed open, except in a box of the tools' own. */
const keepTyping = (e: React.MouseEvent) => {
  if (!(e.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) e.preventDefault();
};

interface ScriptProps {
  lines: TurboScriptLine[];
  time: number;
  playing: boolean;
  onSeek: (t: number) => void;
  /** Change the wording: Review, where every line can be typed into. */
  onEdit?: () => void;
  /** The edit button's words: "Translate in Review" before there is a translation. */
  editLabel?: string;
  /** Above the search: Translate, Paste script and the like. */
  toolbar?: React.ReactNode;
  /** The words of a line typed in: the lines can be edited here. */
  onLineText?: (key: string, text: string) => void;
  /** Enter at the caret: the line cut in two; returns the second half's key, or null when nothing was cut. */
  onSplitLine?: (key: string, value: string, caret: number) => string | null;
  /** The line being typed in: its Shorter, Longer and Same length icons beside it, its wordings under it. */
  renderLineTools?: (key: string, place: TurboLineToolsPlace) => React.ReactNode;
  /** Who says a line, as a picker to change it; null keeps the speaker's name as plain text. */
  renderSpeaker?: (key: string) => React.ReactNode;
  /** The app's Script view (Review's), narrowed by the find words: with it, Cue | Script switches between the two. */
  renderScriptView?: (layout: Layout, query: string, fontPx: number) => React.ReactNode;
}

/**
 * Turbo's Script panel: every dub line in time order, the dub's words over the
 * original's in grey. The line being heard is lit and kept in view while it
 * plays. With `onLineText` it is Turbo's script editor: a click on the words
 * puts the caret at that letter right there, with no box opened, and a click
 * anywhere else ends it and keeps the words. Enter cuts the line at the caret
 * (`onSplitLine`), Esc puts the words back, ↑ and ↓ go on to the line before
 * or after. Cue shows one line a row; Script is Review's Script view, long
 * paragraphs typed straight into. ⤢ (Ctrl + Shift + E) opens the same script
 * in a big window, the original beside the dub. Sync itself never changes it.
 */
export const TurboScriptPanel: React.FC<ScriptProps> = (props) => {
  const [big, setBig] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        setBig((was) => !was);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <>
      <ScriptBody {...props} layout="panel" onOpenBig={() => setBig(true)} />
      {big && createPortal(<BigScript {...props} onClose={() => setBig(false)} />, document.body)}
    </>
  );
};

/** The script in a big window over the editor: the original beside the dub, bigger words, resized from its corner. */
const BigScript: React.FC<ScriptProps & { onClose: () => void }> = ({ onClose, ...props }) => {
  const boxRef = useRef<HTMLElement>(null);
  const [size] = useState(() => {
    try {
      const kept = JSON.parse(localStorage.getItem(SIZE_KEY) || 'null') as { w: number; h: number } | null;
      if (kept && kept.w > 0 && kept.h > 0) return kept;
    } catch {
      // The size it opens at.
    }
    return { w: Math.min(1100, window.innerWidth * 0.92), h: Math.min(780, window.innerHeight * 0.86) };
  });
  // A size dragged from the corner is kept for next time.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    let timer = 0;
    const watch = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        try {
          localStorage.setItem(SIZE_KEY, JSON.stringify({ w: Math.round(el.offsetWidth), h: Math.round(el.offsetHeight) }));
        } catch {
          // Kept for this window only.
        }
      }, 300);
    });
    watch.observe(el);
    return () => {
      watch.disconnect();
      window.clearTimeout(timer);
    };
  }, []);
  // Esc closes it, unless it is putting typed words back first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if ((document.activeElement as HTMLElement | null)?.closest?.('[data-turbo-line-text]')) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const downOnVeil = useRef(false);
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]"
      onPointerDown={(e) => (downOnVeil.current = e.target === e.currentTarget)}
      onClick={(e) => {
        // Only a click begun on the dimmed page closes it: not the end of a resize drag.
        if (e.target === e.currentTarget && downOnVeil.current) onClose();
      }}
    >
      <PageScrollLock />
      <section
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-label="Script"
        className="relative flex flex-col min-w-[560px] min-h-[380px] max-w-[96vw] max-h-[94vh] rounded-[14px] border border-slate-700/80 bg-[#121317] shadow-2xl shadow-black/70 text-slate-100 overflow-hidden [resize:both]"
        style={{ width: size.w, height: size.h }}
      >
        <ScriptBody {...props} layout="window" onClose={onClose} />
      </section>
    </div>
  );
};

const ScriptBody: React.FC<ScriptProps & { layout: Layout; onOpenBig?: () => void; onClose?: () => void }> = ({
  lines,
  time,
  playing,
  onSeek,
  onEdit,
  editLabel = 'Change wording in Review',
  toolbar,
  onLineText,
  onSplitLine,
  renderLineTools,
  renderSpeaker,
  renderScriptView,
  layout,
  onOpenBig,
  onClose,
}) => {
  const wide = layout === 'window';
  const [query, setQuery] = useState('');
  const [view, setViewState] = useState<TurboScriptView>(() => loadView(layout));
  const setView = (next: TurboScriptView) => {
    setViewState(next);
    try {
      localStorage.setItem(VIEW_KEY[layout], next);
    } catch {
      // Kept for this window only.
    }
  };
  const [fontPx, setFontState] = useState(() => loadFont(layout));
  const bumpFont = (by: number) =>
    setFontState((was) => {
      const size = Math.min(FONT_MAX, Math.max(FONT_MIN, Math.round(was + by)));
      try {
        localStorage.setItem(FONT_KEY[layout], String(size));
      } catch {
        // Kept for this window only.
      }
      return size;
    });
  /** The line being typed in, what is typed (null: nothing yet), and where the caret goes. */
  const [picked, setPicked] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const caretAt = useRef<number | null>(null);
  /** True while the caret moves on by itself (Enter, ↑ ↓, Esc): the box losing it then is not a click away. */
  const moving = useRef(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const editable = Boolean(onLineText);
  const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();
  const keep = (key: string, text: string) => {
    const line = lines.find((l) => l.key === key);
    if (line && onLineText && tidy(text) !== line.target.trim()) onLineText(key, tidy(text));
  };
  const goTo = (key: string | null, caret: number) => {
    moving.current = true;
    caretAt.current = caret;
    setDraft(null);
    setPicked(key);
  };
  const pick = (l: TurboScriptLine, caret: number) => {
    if (picked && draft !== null && picked !== l.key) keep(picked, draft);
    goTo(l.key, caret);
    onSeek(l.start);
  };
  useLayoutEffect(() => {
    moving.current = false;
    const el = textRef.current;
    if (!el || caretAt.current === null) return;
    el.focus();
    const at = Math.min(caretAt.current, el.value.length);
    el.setSelectionRange(at, at);
    caretAt.current = null;
  }, [picked]);
  // A line gone from the script (joined, undone) is no longer open.
  useEffect(() => {
    if (picked && !lines.some((l) => l.key === picked)) setPicked(null);
  }, [lines, picked]);

  const needle = query.trim().toLowerCase();
  const matches = (l: TurboScriptLine) => !needle || `${l.target} ${l.source} ${l.speaker ?? ''}`.toLowerCase().includes(needle);
  const shown = useMemo(() => lines.filter(matches), [lines, needle]);
  const order = useMemo(() => shown.map((l) => l.key), [shown]);
  const scriptShown = view === 'script' && Boolean(renderScriptView);

  // The line under the playhead, or the last one started before it.
  let at = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].start <= time + 0.01) at = i;
    else break;
  }
  const atKey = at >= 0 && time <= lines[at].end + 0.25 ? lines[at].key : null;
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!playing || !atKey || picked) return;
    const row = listRef.current?.querySelector<HTMLElement>(`[data-line="${CSS.escape(atKey)}"]`);
    row?.scrollIntoView({ block: 'nearest' });
  }, [atKey, playing, picked]);

  /** A click on a line's words: the caret goes to the letter clicked, as in a subtitle editor. */
  const clickLine = (l: TurboScriptLine) => (e: React.MouseEvent) => {
    if (!editable) {
      onSeek(l.start);
      return;
    }
    if (l.key === picked) return;
    const sel = window.getSelection();
    const inText = (e.target as HTMLElement).closest('[data-line-text]');
    pick(l, inText && sel && sel.anchorNode && inText.contains(sel.anchorNode) ? sel.anchorOffset : l.target.length);
  };

  const textStyle = { fontSize: fontPx, lineHeight: 1.42 };
  /** A line's words: as they are, or, being typed in, the same words in the same place with a caret. */
  const words = (l: TurboScriptLine, inline: boolean, lit: boolean) => {
    if (editable && l.key === picked)
      return (
        <PhoneticTextarea
          ref={textRef}
          rows={1}
          value={draft ?? l.target}
          onChange={setDraft}
          onBlur={() => {
            if (moving.current) return;
            if (draft !== null) keep(l.key, draft);
            setDraft(null);
            setPicked(null);
          }}
          onEnter={(value, caret) => {
            const next = onSplitLine ? onSplitLine(l.key, value, caret) : null;
            if (next === null) {
              keep(l.key, value);
              goTo(null, 0);
              textRef.current?.blur();
              return;
            }
            goTo(next, 0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault();
            else if (e.key === 'Escape') {
              e.stopPropagation();
              e.preventDefault();
              goTo(null, 0);
            } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
              const up = e.key === 'ArrowUp';
              const rows = caretRows(e.currentTarget);
              if (!(up ? rows.first : rows.last)) return;
              const to = order[order.indexOf(l.key) + (up ? -1 : 1)];
              const toLine = to ? lines.find((x) => x.key === to) : undefined;
              if (!toLine) return;
              e.preventDefault();
              keep(l.key, e.currentTarget.value);
              goTo(toLine.key, up ? toLine.target.length : 0);
              onSeek(toLine.start);
            }
          }}
          aria-label={onSplitLine ? 'Line words. Enter cuts the line at the caret.' : 'Line words'}
          data-turbo-line-text
          data-review-text={draft === null ? '' : undefined}
          style={textStyle}
          className={`${inline ? 'inline-block align-top max-w-full min-w-[3ch]' : 'block w-full'} resize-none overflow-hidden bg-transparent p-0 m-0 border-0 outline-none text-white caret-violet-300 [field-sizing:content]`}
        />
      );
    return (
      <span data-line-text style={inline ? undefined : textStyle} className={`${inline ? '' : 'block'} ${lit ? 'text-white' : 'text-slate-200'} ${editable ? 'cursor-text' : ''}`}>
        {l.target || <span className="text-slate-500 italic text-[12px]">No words</span>}
      </span>
    );
  };
  const tools = (key: string, place: TurboLineToolsPlace) => {
    if (!renderLineTools || key !== picked) return null;
    const made = renderLineTools(key, place);
    if (!made) return null;
    return (
      <div onMouseDown={keepTyping} onClick={(e) => e.stopPropagation()} className={place === 'side' ? 'mt-1.5' : ''}>
        {made}
      </div>
    );
  };
  const timeButton = (l: TurboScriptLine) => (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onSeek(l.start);
      }}
      title="Go to this line"
      className="pt-0.5 font-mono text-[10.5px] tabular-nums text-slate-500 hover:text-slate-200 cursor-default"
    >
      {clock(l.start)}
    </button>
  );
  const rowTone = (open: boolean, lit: boolean) =>
    open ? 'bg-white/[.045] shadow-[inset_2px_0_0_#a78bfa]' : lit ? 'bg-violet-500/10 shadow-[inset_2px_0_0_#8b5cf6]' : 'hover:bg-white/[.03]';

  /** One line a row, the same in the panel and the big window: its time, then the dub's words with the original's under them. */
  const cueRows = () =>
    shown.map((l) => {
      const open = l.key === picked;
      const lit = l.key === atKey;
      return (
        <div
          key={l.key}
          role="listitem"
          data-line={l.key}
          onClick={clickLine(l)}
          className={`grid ${wide ? 'grid-cols-[80px_minmax(0,1fr)] gap-3 px-5 py-3' : 'grid-cols-[66px_minmax(0,1fr)] gap-2 px-3 py-2'} border-b border-[#1b1c20] cursor-default ${rowTone(open, lit)}`}
        >
          <span className="min-w-0 flex flex-col items-start">
            {timeButton(l)}
            {tools(l.key, 'side')}
          </span>
          <span className="min-w-0">
            {(() => {
              const picker = renderSpeaker?.(l.key);
              if (picker)
                return (
                  <span className="flex mb-0.5" onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
                    {picker}
                  </span>
                );
              return l.speaker ? (
                <span className="block text-[10.5px] text-slate-500">
                  <SpeakerName name={l.speaker} />
                </span>
              ) : null;
            })()}
            {words(l, false, lit)}
            {l.source && (
              <span className="block mt-0.5 text-slate-500" style={{ fontSize: Math.max(10.5, fontPx * 0.85), lineHeight: 1.4 }}>
                {l.source}
              </span>
            )}
            {tools(l.key, 'below')}
          </span>
        </div>
      );
    });

  const fontControls = (
    <div role="group" aria-label="Text size" className="shrink-0 inline-flex items-center h-8 rounded-lg border border-edge bg-[#0d0e10]">
      <button
        type="button"
        onClick={() => bumpFont(-1)}
        disabled={fontPx <= FONT_MIN}
        title="Smaller text"
        aria-label="Smaller text"
        className="w-7 h-full grid place-items-center text-slate-400 hover:text-white disabled:opacity-40 cursor-default"
      >
        <AArrowDown className="w-3.5 h-3.5" />
      </button>
      <span className="w-5 text-center text-[10.5px] tabular-nums text-slate-400" title={`Text size ${fontPx}`}>
        {fontPx}
      </span>
      <button
        type="button"
        onClick={() => bumpFont(1)}
        disabled={fontPx >= FONT_MAX}
        title="Bigger text"
        aria-label="Bigger text"
        className="w-7 h-full grid place-items-center text-slate-400 hover:text-white disabled:opacity-40 cursor-default"
      >
        <AArrowUp className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  const viewSwitch = renderScriptView && (
    <div role="radiogroup" aria-label="Show the script" className="shrink-0 inline-flex p-0.5 rounded-lg bg-[#0d0e10] border border-edge">
      {(
        [
          ['cue', 'Cue', 'One line a row, with its time'],
          ['script', 'Script', 'Long paragraphs, the original beside the dub, typed straight into'],
        ] as const
      ).map(([id, label, hint]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={view === id}
          title={hint}
          onClick={() => setView(id)}
          className={`h-6 px-2.5 rounded-md text-[11.5px] cursor-default ${view === id ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-100'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
  const find = (
    <label className={`h-8 flex items-center gap-2 px-2.5 rounded-lg bg-[#0d0e10] border border-edge text-slate-400 focus-within:border-violet-500/60 ${wide ? 'w-60' : 'flex-1 min-w-0'}`}>
      <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={`Find in ${lines.length} lines`}
        aria-label="Find in the script"
        className="flex-1 min-w-0 bg-transparent text-[12.5px] text-slate-100 placeholder:text-slate-500 outline-none"
      />
      {query && (
        <button type="button" onClick={() => setQuery('')} aria-label="Clear the search" className="w-5 h-5 rounded grid place-items-center hover:text-slate-100 cursor-default">
          <X className="w-3 h-3" />
        </button>
      )}
    </label>
  );
  const empty = shown.length === 0 && (
    <p className="p-4 text-[12px] text-slate-500">{lines.length ? 'No line has that.' : 'No dub lines yet.'}</p>
  );
  const keysHint = editable && !scriptShown && (
    <div className="shrink-0 px-3 py-1.5 border-t border-edge flex flex-wrap gap-x-3 gap-y-0.5 text-[10.5px] text-slate-500">
      <span>Click the words to type</span>
      {onSplitLine && <span>Enter cuts the line</span>}
      <span>Esc puts it back</span>
      <span>↑ ↓ lines</span>
      <span>Click outside to finish</span>
    </div>
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {wide && (
        <div className="h-12 shrink-0 flex items-center gap-3 pl-4 pr-2.5 border-b border-edge">
          <span className="text-[14px] font-semibold">Script</span>
          <span className="text-[11.5px] text-slate-500">{lines.length} lines</span>
          {viewSwitch}
          <span className="flex-1" />
          <button
            type="button"
            onClick={onClose}
            title="Close (Esc)"
            aria-label="Close the big script window"
            className="w-8 h-8 rounded-full grid place-items-center text-slate-400 hover:text-white hover:bg-slate-800 cursor-default"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {(toolbar || wide) && (
        <div className={`shrink-0 border-b border-edge flex flex-wrap items-center gap-1.5 ${wide ? 'px-4 py-2' : 'p-2'}`}>
          {toolbar}
          {wide && <span className="flex-1" />}
          {wide && fontControls}
          {wide && find}
        </div>
      )}
      {!wide && (
        <div className="shrink-0 p-2 border-b border-edge flex items-center gap-1.5">
          {find}
          {viewSwitch}
          {fontControls}
          {onOpenBig && (
            <button
              type="button"
              onClick={onOpenBig}
              title="Open the script in a big window (Ctrl + Shift + E)"
              aria-label="Open the script in a big window"
              className="w-8 h-8 shrink-0 rounded-lg grid place-items-center text-slate-400 hover:text-white hover:bg-white/5 cursor-default"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
      <div ref={listRef} role="list" aria-label="Script" className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
        {scriptShown && renderScriptView ? renderScriptView(layout, query, fontPx) : empty || cueRows()}
      </div>
      {keysHint}
      {onEdit && !wide && (
        <div className="shrink-0 p-2 border-t border-edge">
          <button
            type="button"
            onClick={onEdit}
            title="Open Review to change the wording; the next Sync voices the lines changed"
            className="w-full h-8 rounded-lg border border-edge text-[12.5px] text-slate-200 hover:bg-white/5 hover:text-white flex items-center justify-center gap-1.5 cursor-default"
          >
            <PencilLine className="w-3.5 h-3.5" />
            {editLabel}
          </button>
        </div>
      )}
    </div>
  );
};

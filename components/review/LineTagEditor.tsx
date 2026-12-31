import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ear, Lock, Pause, Play, RotateCcw, Tag, X } from 'lucide-react';
import type { AudioSegment } from '../../types';
import type { VoiceExpression } from '../../services/elevenLabsService';
import type { ExpressionLine } from '../../services/expressionTags';
import { PERFORMANCE_TAG_GROUPS } from '../../server/lib/sourceSections.js';
import { AnchoredPopover } from '../AnchoredPopover';
import { StableLabel } from '../StableLabel';
import { heardTags, insertTagAt, linePieces, originalAt, pauseSeconds, pauseTag, removeTagAt, sourceLinePieces } from '../../services/lineTags';

/**
 * Tagging a Review line by hand, from the original (Mock A), in a small window
 * its tag button opens (LineTagsButton): a click on the line only types. The
 * original line with its pauses and ▶, and the dub line word by word with a
 * place between every two words. A click there offers first what the
 * original speaker did at that spot (a tag heard there, the pause they made),
 * then every tag. Tags placed by hand are the user's: voiced whatever the
 * Expression (on a voice that takes tags) and kept when the line is heard
 * again. The words never change.
 */

const PAUSES = [0.3, 0.5, 1];
const EXPRESSIONS: { id: VoiceExpression; label: string; tip: string }[] = [
  { id: 'off', label: 'Off', tip: 'Off: the voice reads as it likes. Your own tags are still voiced.' },
  { id: 'neutral', label: 'Neutral', tip: 'Neutral: a steady read. Your own tags are still voiced.' },
  { id: 'natural', label: 'Natural', tip: 'Natural: every line is tagged from the original speaker. Your own tags win.' },
];

const chip = 'inline-flex items-center gap-0.5 h-[19px] pl-1.5 pr-0.5 rounded-[5px] border font-mono text-[10.5px] leading-none align-middle whitespace-nowrap';

export interface LineTagEditorProps {
  segment: AudioSegment;
  /** The line as written. */
  text: string;
  /** The line's tags in use: heard (Natural) or placed by hand. */
  entry: ExpressionLine | null;
  /** Tags heard with older rules, shown faded until heard again. */
  old?: ExpressionLine | null;
  /** The line as heard from the original, to offer where the speaker did it. */
  heard: string | null;
  /** Natural is on and hearing lines now. */
  listening: boolean;
  /** Every voice performs tags (Eleven v3/v4, Sonic 3). */
  takesTags: boolean;
  onChange: (tagged: string) => void;
  /** Drops the line's own tags. */
  onReset?: () => void;
  /** Hears this line's part of the original now; absent without the source audio. */
  onHear?: () => void;
  hearing?: boolean;
  hearError?: string | null;
  onPlayOriginal: () => void;
  playing?: boolean;
  expression?: VoiceExpression;
  onExpressionChange?: (expression: VoiceExpression) => void;
  /** Tags off (Tags window): nothing here is voiced until they are on. */
  tagsOff?: boolean;
}

export const LineTagEditor: React.FC<LineTagEditorProps> = ({
  segment,
  text,
  entry,
  old = null,
  heard,
  listening,
  takesTags,
  onChange,
  onReset,
  onHear,
  hearing = false,
  hearError = null,
  onPlayOriginal,
  playing = false,
  expression,
  onExpressionChange,
  tagsOff = false,
}) => {
  const [menuAt, setMenuAt] = useState<number | null>(null);
  const [custom, setCustom] = useState('');
  const [query, setQuery] = useState('');
  const menu = useRef<HTMLDivElement>(null);
  /** The word menu opens up, or leftwards, where the window has no room for it. */
  const [menuSide, setMenuSide] = useState({ up: false, left: false });
  useEffect(() => {
    if (menuAt === null) return;
    const close = (e: PointerEvent) => {
      if (!menu.current?.contains(e.target as Node)) setMenuAt(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Esc closes the menu first; the window it is in stays.
      e.preventDefault();
      setMenuAt(null);
    };
    // Heard on the way down: the window it is in keeps its clicks to itself.
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [menuAt]);
  useEffect(() => setCustom(''), [menuAt]);
  useEffect(() => setQuery(''), [menuAt]);

  const fading = !entry && Boolean(old);
  const tagged = (entry ?? old)?.text ?? text;
  const pieces = useMemo(() => linePieces(tagged), [tagged]);
  const wordCount = pieces.filter((p) => p.kind === 'word').length;
  const fromOriginal = useMemo(() => originalAt(text, heard, segment.pausedTarget), [text, heard, segment.pausedTarget]);
  const heardList = useMemo(() => heardTags(heard), [heard]);
  const source = useMemo(() => sourceLinePieces(segment), [segment]);
  if (!text.trim()) return null;

  const mine = Boolean(entry?.mine);
  const tagsAt = (at: number) => pieces.flatMap((p) => (p.kind === 'tag' && p.at === at ? [p.tag] : []));
  const put = (tag: string) => {
    if (menuAt === null || !tag.trim()) return;
    onChange(insertTagAt(tagged, menuAt, tag.trim()));
    setMenuAt(null);
  };
  const canUseHeard = Boolean(heard && heard !== tagged && (mine || !entry));

  // The word menu's search: what is typed without brackets, and the library's tags it can find.
  const typed = query.trim().replace(/[[\]]/g, '');
  const needle = typed.toLowerCase();
  const allTags: string[] = PERFORMANCE_TAG_GROUPS.flatMap((g: { tags: string[] }) => g.tags);
  const shownTag = (t: string) => !needle || t.toLowerCase().includes(needle);

  const gap = (at: number) => {
    const hint = (fromOriginal.get(at) || []).filter((t) => !tagsAt(at).includes(t));
    const open = menuAt === at;
    return (
      <span key={`gap-${at}`} className="relative inline-block align-middle" ref={open ? menu : undefined}>
        <button
          type="button"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setMenuSide({ up: window.innerHeight - r.bottom < 300 && r.top > 300, left: r.left + 250 > window.innerWidth });
            setMenuAt(open ? null : at);
          }}
          className={`group relative inline-flex h-[19px] w-[9px] items-center justify-center rounded-sm ${open ? 'bg-indigo-500/25' : 'hover:bg-indigo-500/15'}`}
          title={hint.length ? `The original here: ${hint.map((t) => `[${t}]`).join(' ')}. Click to add a tag.` : 'Add a tag here'}
          aria-label={at === wordCount ? 'Add a tag at the end' : `Add a tag before word ${at + 1}`}
        >
          <span className={`block h-3 w-[2px] rounded-full ${open ? 'bg-indigo-300' : hint.length ? 'bg-amber-400/70' : 'bg-transparent group-hover:bg-indigo-400/70'}`} />
        </button>
        {open && (
          <div className={`absolute ${menuSide.left ? 'right-0' : 'left-0'} ${menuSide.up ? 'bottom-[22px]' : 'top-[22px]'} z-40 w-60 max-h-72 overflow-y-auto rounded-lg border border-edge bg-slate-900 p-1 text-[11.5px] shadow-xl`}>
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                // Enter takes the first tag that has the search in it, else what was typed.
                if (e.key === 'Enter' && typed) {
                  e.preventDefault();
                  put([...hint, ...heardList.filter((t) => pauseSeconds(t) === null), ...allTags].find((t) => t.toLowerCase().includes(needle)) ?? typed);
                }
              }}
              placeholder="Search tags, or type your own"
              aria-label="Search tags"
              className="mb-1 w-full rounded border border-edge bg-slate-950 px-1.5 py-1 font-mono text-[11px] text-slate-200 outline-none focus:border-indigo-500"
            />
            {typed && !allTags.some((t) => t.toLowerCase() === needle) && (
              <button type="button" onClick={() => put(typed)} className="mb-1 w-full rounded px-2 py-1 text-left text-indigo-300 hover:bg-slate-800">
                + Add "{typed}" as your own
              </button>
            )}
            {hint.some(shownTag) && (
              <>
                <div className="px-2 pt-1 pb-0.5 text-[10px] text-amber-300/80">The original, here</div>
                {hint.filter(shownTag).map((t) => (
                  <button key={`h-${t}`} type="button" onClick={() => put(t)} className="w-full rounded px-2 py-1 text-left font-mono text-amber-200 hover:bg-slate-800">
                    [{t}]
                  </button>
                ))}
              </>
            )}
            {heardList.filter((t) => !hint.includes(t) && pauseSeconds(t) === null && shownTag(t)).length > 0 && (
              <>
                <div className="px-2 pt-1.5 pb-0.5 text-[10px] text-indigo-300/80">Heard in this line</div>
                {heardList
                  .filter((t) => !hint.includes(t) && pauseSeconds(t) === null && shownTag(t))
                  .map((t) => (
                    <button key={`l-${t}`} type="button" onClick={() => put(t)} className="w-full rounded px-2 py-1 text-left font-mono text-indigo-200 hover:bg-slate-800">
                      [{t}]
                    </button>
                  ))}
              </>
            )}
            {!needle && (
              <>
            <div className="px-2 pt-1.5 pb-0.5 text-[10px] text-slate-500">Pause</div>
            <div className="flex gap-1 px-1.5 pb-1">
              {PAUSES.map((s) => (
                <button key={s} type="button" onClick={() => put(pauseTag(s))} className="rounded px-1.5 py-0.5 font-mono text-amber-200/90 hover:bg-slate-800">
                  {s}s
                </button>
              ))}
            </div>
              </>
            )}
            {PERFORMANCE_TAG_GROUPS.filter((g: { tags: string[] }) => g.tags.some(shownTag)).map((group: { name: string; tags: string[] }) => (
              <div key={group.name}>
                <div className="px-2 pt-1.5 pb-0.5 text-[10px] text-slate-500">{group.name}</div>
                <div className="flex flex-wrap gap-0.5 px-1 pb-0.5">
                  {group.tags.filter(shownTag).map((t) => (
                    <button key={t} type="button" onClick={() => put(t)} className="rounded px-1.5 py-0.5 font-mono text-[11px] text-slate-300 hover:bg-slate-800">
                      [{t}]
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <form
              className="flex gap-1 border-t border-edge p-1.5 mt-1"
              onSubmit={(e) => {
                e.preventDefault();
                put(custom.replace(/[[\]]/g, ''));
              }}
            >
              <input
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                placeholder="Any tag, e.g. laughs"
                className="min-w-0 flex-1 rounded border border-edge bg-slate-950 px-1.5 py-0.5 font-mono text-[11px] text-slate-200 outline-none focus:border-indigo-500"
                aria-label="Any tag"
              />
              <button type="submit" disabled={!custom.trim()} className="rounded px-2 text-[11px] text-indigo-300 hover:bg-slate-800 disabled:opacity-40">
                Add
              </button>
            </form>
          </div>
        )}
      </span>
    );
  };

  const tagChip = (tag: string, index: number) => {
    const pause = pauseSeconds(tag) !== null;
    const tone = pause
      ? 'bg-amber-500/10 text-amber-200 border-amber-500/30'
      : mine
        ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
        : 'bg-indigo-500/10 text-indigo-200 border-indigo-500/25';
    return (
      <span key={`t-${index}`} className={`${chip} ${tone} ${fading ? 'opacity-50 line-through decoration-slate-500' : ''}`}>
        [{tag}]
        <button
          type="button"
          onClick={() => onChange(removeTagAt(tagged, index))}
          className="ml-0.5 flex h-3.5 w-3.5 items-center justify-center rounded text-slate-500 hover:bg-slate-800 hover:text-rose-300"
          title="Remove this tag"
          aria-label={`Remove tag ${tag}`}
        >
          <X className="h-2.5 w-2.5" />
        </button>
      </span>
    );
  };

  // The dub line: a place before every word and at the end, each with the tags there, then the word.
  const dub: React.ReactNode[] = [];
  let tagIndex = 0;
  for (let at = 0; at <= wordCount; at++) {
    dub.push(gap(at));
    for (const piece of pieces) if (piece.kind === 'tag' && piece.at === at) dub.push(tagChip(piece.tag, tagIndex++));
    const word = pieces.find((p) => p.kind === 'word' && p.word === at);
    if (word && word.kind === 'word') dub.push(<span key={`w-${at}`}>{word.text}</span>);
  }

  return (
    <div className="px-3 py-2.5 text-[11.5px]" onClick={(e) => e.stopPropagation()}>
      {/* The original: ▶, its words, and where the speaker paused. */}
      <div className="flex items-start gap-2">
        <button
          type="button"
          onClick={onPlayOriginal}
          className={`mt-px inline-flex h-[22px] shrink-0 items-center gap-1 rounded-md border px-1.5 text-[11px] ${
            playing ? 'border-indigo-500 bg-indigo-500 text-white' : 'border-edge text-slate-300 hover:border-indigo-400 hover:text-indigo-300'
          }`}
          title="Hear the original line"
        >
          {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />} Original
        </button>
        <div className="min-w-0 flex-1 leading-[22px] text-slate-400">
          {source.length > 0 ? (
            source.map((w, i) => (
              <React.Fragment key={i}>
                {w.text}
                {w.pause !== null && (
                  <span className="mx-1 rounded bg-amber-500/10 px-1 font-mono text-[10px] text-amber-300" title={`The speaker paused ${w.pause}s here`}>
                    ‖ {w.pause}s
                  </span>
                )}{' '}
              </React.Fragment>
            ))
          ) : (
            <span className="text-slate-600">No original text for this line</span>
          )}
        </div>
        {onHear && (
          <button
            type="button"
            onClick={onHear}
            disabled={hearing}
            className="mt-px inline-flex h-[22px] shrink-0 items-center gap-1 rounded-md border border-edge px-1.5 text-[11px] text-slate-300 hover:border-indigo-400 hover:text-indigo-300 disabled:opacity-60"
            title={heard ? 'Hear the original again for this line: what the speaker did is offered where they did it. Your tags stay.' : 'Hear how the original speaker says this line: what they did is offered where they did it. Your tags stay.'}
          >
            {hearing ? <span className="h-3 w-3 animate-spin rounded-full border-2 border-indigo-400/30 border-t-indigo-300" /> : <Ear className="h-3 w-3" />}
            <StableLabel at={hearing ? 1 : heard ? 2 : 0} align="start">
              {['Hear the original', 'Hearing…', 'Hear again']}
            </StableLabel>
          </button>
        )}
      </div>
      {/* Its row is there before anything is heard: the answer must not move the words being clicked. */}
      {(onHear || heardList.length > 0) && (
        <div className="mt-0.5 h-4 truncate pl-[74px] text-[10.5px] text-slate-500" title={hearError || undefined}>
          {hearError ? (
            <span className="text-rose-300">Couldn't hear the original: {hearError}</span>
          ) : heardList.length > 0 ? (
            <>
              Heard: <span className="font-mono text-indigo-300/80">{heardList.map((t) => `[${t}]`).join(' ')}</span>
            </>
          ) : null}
        </div>
      )}

      {/* The dub line, word by word: click between two words to put a tag there. */}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-[3px] gap-y-1 text-[13.5px] leading-[22px] text-slate-100">{dub}</div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
        {expression && onExpressionChange && (
          <span className="inline-flex overflow-hidden rounded-md border border-edge" role="group" aria-label="Expression">
            {EXPRESSIONS.map((e) => (
              <button
                key={e.id}
                type="button"
                onClick={() => onExpressionChange(e.id)}
                className={`px-2 py-0.5 ${expression === e.id ? 'bg-slate-800 font-semibold text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}
                title={e.tip}
                aria-pressed={expression === e.id}
              >
                {e.label}
              </button>
            ))}
          </span>
        )}
        {mine && onReset && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex h-[22px] items-center gap-1 rounded-md border border-edge px-2 text-slate-400 hover:text-slate-200"
            title={heard ? 'Drop your tags: back to the ones heard from the original' : 'Drop your tags'}
          >
            <RotateCcw className="h-3 w-3" /> Reset
          </button>
        )}
        {canUseHeard && (
          <button type="button" onClick={() => onChange(heard!)} className="h-[22px] rounded-md border border-edge px-2 text-slate-300 hover:border-indigo-400 hover:text-indigo-300" title="Put the tags heard from the original on this line, as yours">
            Use heard tags
          </button>
        )}
        <span className="flex-1" />
        {listening && !entry && <span className="text-indigo-300">Hearing tags…</span>}
        {fading && !listening && <span className="text-slate-500">Old tags · updated in a moment</span>}
        {mine && (
          <span className="inline-flex items-center gap-1 text-emerald-300/80" title="Your tags: voiced whatever the Expression, and kept when the line is heard again.">
            <Lock className="h-3 w-3" /> Your tags
          </span>
        )}
        {tagsOff && <span className="text-amber-300/80" title="Turn tags on in the Tags window to voice them.">Tags are off: not voiced</span>}
        {!tagsOff && !takesTags && <span className="text-amber-300/80">Tags are voiced only on Eleven v3/v4 or Sonic 3</span>}
        {takesTags && !mine && !entry && !listening && !fading && <span className="text-slate-500">Click between two words to add a tag</span>}
      </div>
    </div>
  );
};

/**
 * The tag button at the end of a Review line: shown on the picked or hovered
 * row, green with the user's own tags, violet with heard ones. Its window
 * floats, so neither picking a line nor tagging it moves the rows.
 */
export const LineTagsButton: React.FC<
  LineTagEditorProps & { open: boolean; onOpenChange: (open: boolean) => void; /** The row is picked: the button stays in view. */ shown: boolean }
> = ({ open, onOpenChange, shown, ...editor }) => {
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const tagged = Boolean(editor.entry && heardTags(editor.entry.text).length > 0);
  const hearingNow = editor.listening && !editor.entry;
  const tone = editor.tagsOff || !tagged ? 'text-slate-500' : editor.entry?.mine ? 'text-emerald-400' : 'text-indigo-300';
  return (
    <>
      <button
        ref={setButton}
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-label="Tags of this line"
        aria-expanded={open}
        title={hearingNow ? 'Hearing tags…' : editor.tagsOff ? 'Tags of this line (tags are off: not voiced)' : 'Tags of this line'}
        className={`flex h-[22px] w-[22px] items-center justify-center rounded-md cursor-default hover:bg-slate-800 hover:text-slate-100 ${
          open ? 'bg-slate-800 text-slate-100' : `${tone} ${shown || hearingNow ? '' : 'invisible group-hover:visible group-focus-within:visible'}`
        }`}
      >
        {/* Heard now: told here, in the button's own place, so a run of the whole script moves no line. */}
        {hearingNow ? <span role="status" aria-label="Hearing tags" className="h-3 w-3 animate-spin rounded-full border-2 border-indigo-400/30 border-t-indigo-300" /> : <Tag className="h-3.5 w-3.5" />}
      </button>
      {open && (
        <AnchoredPopover anchor={button} onClose={() => onOpenChange(false)} width={580} height={440} fitContent spill label="Tags of this line">
          <LineTagEditor {...editor} />
        </AnchoredPopover>
      )}
    </>
  );
};

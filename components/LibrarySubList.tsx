import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Select } from './Select';

/*
 * The Effects Library's kinds within a kind (Titles: Lower thirds, Names…;
 * Effects: Cinematic, Social…), as Mock D (docs/library-subsections-mock.html):
 * a list beside the rail that is the page's table of contents, not a filter.
 * Every kind shows in one scroll; a click jumps there, scrolling lights the
 * one in view, a double-click shows that one alone. Too narrow for the list,
 * the same kinds sit in a dropdown over the cards.
 */

export interface LibrarySub {
  id: string;
  label: string;
  count: number;
  /** A thin line above it: Mine and Recent apart from the kinds, Behind person apart from the titles. */
  gapBefore?: boolean;
}

interface Props {
  /** The kind the list belongs to (Titles, Effects). */
  title: string;
  total: number;
  subs: LibrarySub[];
  /** The Library page's scroll, whose kinds sit in elements marked data-lib-sub. */
  scrollRef: React.RefObject<HTMLDivElement | null>;
  /** The one kind shown alone, or null for every kind. */
  only: string | null;
  /** Every kind again. */
  onAll: () => void;
  onOnly: (id: string) => void;
}

/**
 * Which kind is in view in the page's one scroll, and a jump to a kind. Kept here, not in Video edit,
 * so scrolling the Library draws only this list again (2026-12-19).
 */
const useKindSpy = (scrollRef: Props['scrollRef'], only: string | null, onAll: () => void, title: string) => {
  const [spy, setSpy] = useState<string | null>(null);
  const look = useCallback(() => {
    const box = scrollRef.current;
    if (!box) return;
    const top = box.getBoundingClientRect().top;
    const heads = Array.from(box.querySelectorAll<HTMLElement>('[data-lib-sub]'));
    let at: string | null = null;
    // The last kind whose head is at or above the top edge
    for (const el of heads) if (el.getBoundingClientRect().top - top <= 12) at = el.dataset.libSub ?? null;
    // At the very end, the last kind, however short
    if (heads.length && box.scrollTop > 0 && box.scrollTop + box.clientHeight >= box.scrollHeight - 2) at = heads[heads.length - 1].dataset.libSub ?? at;
    setSpy((was) => (was === at ? was : at));
  }, [scrollRef]);
  useEffect(() => {
    const box = scrollRef.current;
    if (!box) return;
    box.addEventListener('scroll', look, { passive: true });
    return () => box.removeEventListener('scroll', look);
  }, [scrollRef, look, title]);
  const go = (id: string | null) => {
    const box = scrollRef.current;
    if (!box) return;
    const el = id ? box.querySelector<HTMLElement>(`[data-lib-sub="${CSS.escape(id)}"]`) : null;
    // At once, as Resolve's list does: a glide over a few hundred cards is slow and draws every card on the way
    box.scrollTop = el ? el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop : 0;
    setSpy(id);
  };
  /** A jump asked for while one kind showed alone: made once every kind shows again. */
  const pending = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (pending.current !== undefined) {
      const id = pending.current;
      pending.current = undefined;
      go(id);
    } else look();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [only, title]);
  const jump = (id: string | null) => {
    if (only) {
      pending.current = id;
      onAll();
    } else go(id);
  };
  return { spy, jump };
};

/** The list's width, px. */
export const SUB_LIST_WIDTH = 124;

const row = 'relative h-6 shrink-0 flex items-center gap-2 pl-2.5 pr-2 text-left text-[11px] cursor-default outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-slate-400/70';

/** The list beside the rail. */
export const LibrarySubList: React.FC<Props & { onFold: () => void }> = ({ title, total, subs, scrollRef, only, onAll, onOnly, onFold }) => {
  const { spy, jump: onJump } = useKindSpy(scrollRef, only, onAll, title);
  const allOn = only === null && spy === null;
  return (
    <nav aria-label={`Kinds of ${title.toLowerCase()}`} style={{ width: SUB_LIST_WIDTH }} className="shrink-0 min-h-0 flex flex-col border-r border-black bg-black/[0.12]">
      <div className="h-7 shrink-0 flex items-center pl-2.5 pr-1 border-b border-edge">
        <span className="flex-1 truncate text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-500">{title}</span>
        <button
          type="button"
          onClick={onFold}
          title="Fold this list: the kinds go in a dropdown over the cards"
          aria-label={`Fold the kinds of ${title.toLowerCase()}`}
          className="w-6 h-6 rounded-[3px] grid place-items-center text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] cursor-default"
        >
          <PanelLeftClose className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="flex-1 min-h-0 flex flex-col py-1 overflow-y-auto overflow-x-hidden [scrollbar-width:thin]">
        <button
          type="button"
          aria-current={allOn ? 'true' : undefined}
          onClick={() => onJump(null)}
          title={`Every ${title.toLowerCase().replace(/s$/, '')}, kind by kind`}
          className={`${row} ${allOn ? 'text-white' : 'text-slate-300 hover:text-white hover:bg-white/[0.05]'}`}
        >
          {allOn && <span aria-hidden="true" className="absolute left-0 top-1 bottom-1 w-0.5 bg-indigo-400" />}
          <span className="flex-1 truncate">All</span>
          <span className="text-[10px] tabular-nums text-slate-500">{total}</span>
        </button>
        {subs.map((s) => {
          const alone = only === s.id;
          const inView = !only && spy === s.id;
          const none = s.count === 0;
          return (
            <React.Fragment key={s.id}>
              {s.gapBefore && <span aria-hidden="true" className="shrink-0 h-px mx-2 my-1 bg-edge" />}
              <button
                type="button"
                disabled={none}
                aria-current={alone || inView ? 'true' : undefined}
                onClick={() => onJump(s.id)}
                onDoubleClick={() => onOnly(s.id)}
                title={none ? `None yet in ${s.label}` : alone ? `Only ${s.label} · Esc or All shows every kind again` : `Go to ${s.label} · double-click: only these`}
                className={`${row} disabled:opacity-40 ${
                  alone ? 'bg-indigo-500/25 text-white' : inView ? 'text-white' : 'text-slate-300 enabled:hover:text-white enabled:hover:bg-white/[0.05]'
                }`}
              >
                {inView && <span aria-hidden="true" className="absolute left-0 top-1 bottom-1 w-0.5 bg-indigo-400" />}
                <span className="flex-1 truncate">{s.label}</span>
                <span className={`text-[10px] tabular-nums ${alone ? 'text-indigo-200' : 'text-slate-500'}`}>{s.count}</span>
              </button>
            </React.Fragment>
          );
        })}
      </div>
    </nav>
  );
};

/** The same kinds as a dropdown over the cards, when the Library is narrow or the list is folded. */
export const LibrarySubBar: React.FC<Props & { onUnfold?: () => void }> = ({ title, total, subs, scrollRef, only, onAll, onUnfold }) => {
  // Each kind's head over the cards has its own Only these: the bar does not repeat it.
  const { spy, jump: onJump } = useKindSpy(scrollRef, only, onAll, title);
  const value = only ?? spy ?? '';
  return (
    <div className="shrink-0 h-9 flex items-center gap-1.5 px-3 border-b border-edge">
      <Select
        value={value}
        onChange={(v) => (v ? onJump(v) : onJump(null))}
        options={[
          { value: '', label: 'All', hint: String(total) },
          ...subs.filter((s) => s.count > 0).map((s) => ({ value: s.id, label: s.label, hint: String(s.count) })),
        ]}
        ariaLabel={`Kind of ${title.toLowerCase().replace(/s$/, '')}`}
        title="Go to a kind"
        size="sm"
        searchable={false}
        className="w-[150px] shrink-0"
      />
      <span className="flex-1" />
      {onUnfold && (
        <button
          type="button"
          onClick={onUnfold}
          title="Show the kinds as a list beside the rail"
          aria-label={`Show the kinds of ${title.toLowerCase()} as a list`}
          className="w-6 h-6 rounded-[3px] grid place-items-center text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] cursor-default"
        >
          <PanelLeftOpen className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};

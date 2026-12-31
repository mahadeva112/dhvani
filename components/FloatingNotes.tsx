import React from 'react';

/**
 * Notices that come and go by themselves lie over the page, never in it, so
 * nothing on it moves (user rule, 2026-12-31). `PageNotes` is the app's: a
 * corner under the app bar. `ListNotes` is a list's: over its last rows, put
 * just before the list's foot; the list keeps `LIST_END_ROOM` at its end, so
 * its last row can always be scrolled clear of them.
 */
export const PageNotes: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div data-page-notes="" className="fixed top-[52px] right-3 z-[46] w-[min(27rem,calc(100vw-1.5rem))] flex flex-col gap-2 pointer-events-none [&>*]:pointer-events-auto">{children}</div>
);

const TONES = {
  amber: 'border-amber-500/50 [&_[data-note-mark]]:text-amber-400',
  rose: 'border-rose-500/60 [&_[data-note-mark]]:text-rose-400',
  sky: 'border-sky-600/70 [&_[data-note-mark]]:text-sky-400',
};

export const PageNote: React.FC<{ tone: keyof typeof TONES; role?: 'alert' | 'status'; children: React.ReactNode }> = ({ tone, role = 'alert', children }) => (
  <div role={role} className={`flex flex-wrap items-center justify-end gap-x-2 gap-y-2 px-3 py-2.5 rounded-xl border bg-slate-900 shadow-xl shadow-black/50 text-[12.5px] ${TONES[tone]}`}>
    {children}
  </div>
);

export const LIST_END_ROOM = 'h-20 shrink-0';

export const ListNotes: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="relative h-0 z-30">
    <div data-list-notes="" className="absolute inset-x-3 bottom-2 flex flex-col gap-2 pointer-events-none [&>*:not(.pointer-events-none)]:pointer-events-auto [&>*:not(.pointer-events-none)]:bg-slate-900! [&>*:not(.pointer-events-none)]:shadow-xl [&>*]:shadow-black/50">{children}</div>
  </div>
);

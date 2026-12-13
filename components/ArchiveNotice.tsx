import React, { useEffect, useRef, useState } from 'react';
import { Archive, Check, TriangleAlert, X } from 'lucide-react';
import { ARCHIVE_SAVED_EVENT, revealInArchive, type ArchiveNoticeDetail } from '../services/archive';

/*
 * The small notice after an export went into the archive (Mock C): where it
 * went and Open folder; or, when the file was there already, Replace.
 */
export const ArchiveNotice: React.FC = () => {
  const [notice, setNotice] = useState<ArchiveNoticeDetail | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    const show = (e: Event) => {
      const detail = (e as CustomEvent<ArchiveNoticeDetail>).detail;
      setNotice(detail);
      if (timer.current) window.clearTimeout(timer.current);
      // A question stays until it's answered; news goes by itself.
      if (detail.saved) timer.current = window.setTimeout(() => setNotice(null), 7000);
    };
    window.addEventListener(ARCHIVE_SAVED_EVENT, show);
    return () => {
      window.removeEventListener(ARCHIVE_SAVED_EVENT, show);
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, []);

  if (!notice) return null;
  const close = () => setNotice(null);
  const button = 'h-7 px-2.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-[11.5px] text-slate-200 cursor-default whitespace-nowrap';

  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[80] w-[min(36rem,calc(100vw-2rem))]">
      <div
        role={notice.error ? 'alert' : 'status'}
        className={`flex items-center gap-3 pl-2.5 pr-2 py-2.5 rounded-2xl border bg-slate-900/95 backdrop-blur shadow-2xl shadow-black/50 text-[12.5px] ${
          notice.saved ? 'border-emerald-500/30' : notice.exists ? 'border-amber-500/30' : 'border-rose-500/30'
        }`}
      >
        {notice.saved ? (
          <>
            <span className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-300 flex items-center justify-center shrink-0">
              <Check className="w-4 h-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium text-slate-100">
                {notice.saved.replaced ? 'Replaced in' : 'Saved to'} the archive · {notice.saved.folder}
              </span>
              <span className="block font-mono text-[11px] text-slate-500 truncate" title={notice.saved.path}>
                {notice.saved.name}
              </span>
            </span>
            <button type="button" className={button} onClick={() => revealInArchive(notice.saved!.path).catch(() => {})}>
              Open folder
            </button>
          </>
        ) : notice.exists ? (
          <>
            <span className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-300 flex items-center justify-center shrink-0">
              <Archive className="w-4 h-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium text-slate-100">Already in {notice.exists.folder}. Nothing was written over.</span>
              <span className="block font-mono text-[11px] text-slate-500 truncate">{notice.exists.name}</span>
            </span>
            <button
              type="button"
              className={button}
              onClick={() => {
                const replace = notice.exists!.replace;
                close();
                void replace();
              }}
            >
              Replace
            </button>
          </>
        ) : (
          <>
            <span className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-300 flex items-center justify-center shrink-0">
              <TriangleAlert className="w-4 h-4" />
            </span>
            <span className="min-w-0 flex-1 text-rose-200">Couldn’t save to the archive: {notice.error}</span>
          </>
        )}
        <button type="button" onClick={close} aria-label="Dismiss" className="h-7 w-7 flex items-center justify-center rounded-lg hover:bg-slate-800 text-slate-400 cursor-default">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

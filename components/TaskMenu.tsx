import React, { useEffect, useRef, useState } from 'react';
import { Archive, ChevronDown, ChevronRight, ListChecks } from 'lucide-react';
import { ARCHIVE_CHANGED_EVENT, readArchiveStatus, useArchive } from '../services/archive';
import { openArchive } from './ArchiveWindow';
import { ClickupPanel } from './ClickupChip';
import type { BatchJob } from '../types';

/*
 * The header's Task button (Mock C, 2026-12-13): one button beside Projects
 * in place of the separate Archive and ClickUp icons. Its menu has the
 * ClickUp task (status, opens the task panel) and the Archive (how many files
 * are in the folder, opens the Archive window).
 */

/** How many of the archive's files are in the folder; null while off or unread. */
const useArchiveDone = () => {
  const { plan } = useArchive();
  const [done, setDone] = useState<number | null>(null);
  useEffect(() => {
    if (!plan.active || !plan.target) {
      setDone(null);
      return;
    }
    const read = () =>
      readArchiveStatus(plan.target!, plan.files)
        .then((s) => setDone(s.files.filter((f) => f.exists).length))
        .catch(() => setDone(null));
    read();
    window.addEventListener(ARCHIVE_CHANGED_EVENT, read);
    return () => window.removeEventListener(ARCHIVE_CHANGED_EVENT, read);
  }, [plan.active, plan.target, plan.files]);
  return done;
};

const MenuRow: React.FC<{
  icon: React.ReactNode;
  title: string;
  detail: React.ReactNode;
  onClick: () => void;
}> = ({ icon, title, detail, onClick }) => (
  <button
    type="button"
    role="menuitem"
    onClick={onClick}
    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-white/[0.05] text-left cursor-default"
  >
    {icon}
    <span className="min-w-0 flex-1">
      <span className="block text-[12.5px] font-medium text-slate-100">{title}</span>
      <span className="block text-[11.5px] text-slate-400 truncate">{detail}</span>
    </span>
    <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
  </button>
);

export const TaskMenu: React.FC<{ job: BatchJob }> = ({ job }) => {
  const { archive, plan } = useArchive();
  const done = useArchiveDone();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [clickupOpen, setClickupOpen] = useState(false);
  const clickup = job.clickup ?? null;

  // A click outside or Esc closes the menu.
  useEffect(() => {
    if (!menuOpen) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (menu.current?.contains(t) || button.current?.contains(t)) return;
      setMenuOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setMenuOpen(false);
      button.current?.focus();
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', key);
    };
  }, [menuOpen]);

  const archiveOn = Boolean(archive?.on && plan.active);
  const archiveAll = done !== null && done === plan.files.length;
  const archiveDetail = archiveOn
    ? done !== null
      ? `${done} of ${plan.files.length} in the folder`
      : plan.folder
    : archive?.on
      ? 'Name or folder not ready'
      : 'Off';
  const archiveTone = archiveOn ? 'text-emerald-300 bg-emerald-500/15' : archive?.on ? 'text-amber-300 bg-amber-500/15' : 'text-slate-400 bg-slate-800';
  const statusColor = clickup?.statusColor && clickup.statusColor !== '#87909e' ? clickup.statusColor : '#a78bfa';
  const tip = [clickup ? `ClickUp: ${clickup.status}` : '', archiveOn ? `Archive: ${done ?? '…'} of ${plan.files.length}` : 'Archive off']
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="relative">
      <button
        ref={button}
        type="button"
        onClick={() => {
          setClickupOpen(false);
          setMenuOpen((o) => !o);
        }}
        title={tip}
        aria-label={`Task. ${tip}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        className={`relative h-[34px] px-2.5 flex items-center gap-1.5 rounded-[9px] border text-[12.5px] font-medium whitespace-nowrap transition-colors cursor-default ${
          menuOpen || clickupOpen
            ? 'border-violet-400/50 bg-violet-500/15 text-violet-100'
            : clickup
              ? 'border-violet-500/35 text-violet-200 hover:bg-violet-500/10'
              : 'border-edge text-slate-400 hover:text-slate-100 hover:bg-slate-800/60'
        }`}
      >
        <ListChecks className="w-4 h-4" />
        <span className="hidden lg:inline">Task</span>
        {clickup && <span className="w-2 h-2 rounded-full" style={{ background: statusColor }} aria-hidden="true" />}
        <ChevronDown className="w-3.5 h-3.5 opacity-70" />
      </button>

      {menuOpen && (
        <div
          ref={menu}
          role="menu"
          className="absolute right-0 top-[calc(100%+6px)] z-[900] w-72 p-1.5 rounded-xl border border-slate-700/80 bg-[#16171a] shadow-[0_24px_60px_-12px_rgba(0,0,0,0.95)] animate-in fade-in zoom-in-95 duration-100"
        >
          {clickup && (
            <MenuRow
              icon={
                <span className="w-8 h-8 rounded-lg bg-violet-500/15 text-violet-300 flex items-center justify-center shrink-0">
                  <ListChecks className="w-4 h-4" />
                </span>
              }
              title="ClickUp"
              detail={
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: statusColor }} />
                  <span className="capitalize">{clickup.status}</span>
                  <span className="text-slate-500 truncate">· {clickup.name}</span>
                </span>
              }
              onClick={() => {
                setMenuOpen(false);
                setClickupOpen(true);
              }}
            />
          )}
          <MenuRow
            icon={
              <span className={`relative w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${archiveTone}`}>
                <Archive className="w-4 h-4" />
                {archiveAll && <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400" />}
              </span>
            }
            title="Archive"
            detail={archiveDetail}
            onClick={() => {
              setMenuOpen(false);
              openArchive();
            }}
          />
        </div>
      )}

      {clickupOpen && clickup && <ClickupPanel job={job} anchor={button.current} onClose={() => setClickupOpen(false)} />}
    </div>
  );
};

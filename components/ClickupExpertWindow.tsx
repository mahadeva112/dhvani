import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Check, ExternalLink, ListChecks, Loader2, PanelRightClose, PanelRightOpen, Play, RefreshCw, Search, Send, Square, X } from 'lucide-react';
import { ToolWindow } from './ToolWindow';
import { Select, type SelectOption } from './Select';
import { Avatar, DueMark, PlatformTile, ScriptMark, StatusBar, StatusName, TasksEmpty, TasksLoading, kindOf, taskPeople } from './ClickupTasks';
import type { BatchJob } from '../types';
import { jobStage } from '../services/projects';
import {
  CLICKUP_CHANGED_EVENT,
  addTaskComment,
  hasScript,
  isDoneStatus,
  keptClickupListAt,
  listClickupTasks,
  logToClickup,
  openOutside,
  readTaskComments,
  readTaskTime,
  setTaskField,
  setTaskTimer,
  type ClickupComment,
  type ClickupField,
  type ClickupStatus,
  type ClickupTask,
  type ClickupTime,
  type ProjectClickup,
} from '../services/clickup';

/*
 * ClickUp expert view (Mock A+C, 2026-12-17): the Monthly Calendar as a
 * dense table on the left (views, search, sort, group by status, many tasks
 * picked at once; restyled 2026-12-25 with the parts of From ClickUp) and the
 * picked task in full on the right (fields edited in
 * place, comments, Logs, time). Keyboard first: J/K move, X picks, Space hides
 * the panel, Enter opens the task in Dhvani. A status changes only when the
 * user picks one and presses Move.
 */

type View = 'todo' | 'week' | 'noscript' | 'unlogged' | 'all';
type Tab = 'fields' | 'comments' | 'logs' | 'time';
type SortKey = 'due' | 'name' | 'status';

const VIEWS: { id: View; label: string }[] = [
  { id: 'todo', label: 'To dub' },
  { id: 'week', label: 'Due this week' },
  { id: 'noscript', label: 'No script yet' },
  { id: 'unlogged', label: 'Dubbed, not logged' },
  { id: 'all', label: 'All' },
];

const store = {
  get: <T extends string>(key: string, fallback: T, allowed: readonly string[]): T => {
    const v = localStorage.getItem(`dhvani.clickupExpert.${key}`);
    return v && allowed.includes(v) ? (v as T) : fallback;
  },
  set: (key: string, value: string) => localStorage.setItem(`dhvani.clickupExpert.${key}`, value),
};

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dayText = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const ago = (ms: number) => {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86400) return `${Math.round(s / 3600)} h`;
  return dayText(ms);
};
const hm = (ms: number) => {
  const m = Math.round(ms / 60000);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
};
const hms = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/** Typing in a box: the window's single-key shortcuts stay out of the way. */
const typing = (el: EventTarget | null) => {
  const node = el as HTMLElement | null;
  return Boolean(node && (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.isContentEditable || node.closest('[role="listbox"]')));
};

const Kbd: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <kbd className="inline-flex items-center h-[17px] px-1 rounded border border-slate-700 border-b-2 bg-slate-900 font-mono text-[10.5px] text-slate-400">{children}</kbd>
);

/** Where the task's project stands in Dhvani. */
const ProjectCell: React.FC<{ job?: BatchJob }> = ({ job }) => {
  if (!job) return <span className="text-slate-600">—</span>;
  const stage = jobStage(job);
  if (stage.kind === 'dubbed')
    return (
      <span className="inline-flex items-center gap-1 text-emerald-300">
        <Check className="w-3 h-3" /> Dubbed
      </span>
    );
  if (stage.kind === 'review') return <span className="text-indigo-300">In review</span>;
  if (stage.kind === 'working') return <span className="text-cyan-300">{stage.label}…</span>;
  if (stage.kind === 'error') return <span className="text-rose-300">Failed</span>;
  return <span className="text-slate-400">Not started</span>;
};

const LoggedCell: React.FC<{ job?: BatchJob }> = ({ job }) => {
  if (!job) return <span className="text-slate-600">—</span>;
  const at = job.clickup?.loggedAt;
  if (at) return <span className="text-emerald-300">{dayText(at)}</span>;
  return jobStage(job).kind === 'dubbed' ? <span className="text-amber-300">Not yet</span> : <span className="text-slate-600">—</span>;
};

export const ClickupExpertWindow: React.FC<{
  projects: BatchJob[];
  /** Opens the task window (video, script, archive name) for one task. */
  onOpenTask: (task: ClickupTask) => void;
  /** Opens a project already made from a task. */
  onOpenProject: (id: string) => void;
  onClose: () => void;
  /** Another window is over this one: its keys are not ours. */
  paused?: boolean;
}> = ({ projects, onOpenTask, onOpenProject, onClose, paused = false }) => {
  const [tasks, setTasks] = useState<ClickupTask[] | null>(null);
  const [statuses, setStatuses] = useState<ClickupStatus[]>([]);
  const [readAt, setReadAt] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>(() => store.get('view', 'todo', VIEWS.map((v) => v.id)));
  const [groupBy, setGroupBy] = useState<'status' | 'none'>(() => store.get('group', 'status', ['status', 'none']));
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'due', dir: 1 });
  const [query, setQuery] = useState('');
  const [curId, setCurId] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [lastPick, setLastPick] = useState<string | null>(null);
  const [panel, setPanel] = useState(() => localStorage.getItem('dhvani.clickupExpert.panel') !== '0');
  const [tab, setTab] = useState<Tab>(() => store.get('tab', 'fields', ['fields', 'comments', 'logs', 'time']));
  const [editKey, setEditKey] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const commentRef = useRef<HTMLTextAreaElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    store.set('view', view);
  }, [view]);
  useEffect(() => {
    store.set('group', groupBy);
  }, [groupBy]);
  useEffect(() => {
    store.set('tab', tab);
  }, [tab]);
  useEffect(() => {
    localStorage.setItem('dhvani.clickupExpert.panel', panel ? '1' : '0');
  }, [panel]);

  const load = useCallback(async (fresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const data = await listClickupTasks({ fresh });
      setTasks(data.tasks);
      setStatuses(data.statuses);
      setReadAt(keptClickupListAt() || Date.now());
    } catch (e: any) {
      setError(e?.message || 'ClickUp could not be read.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  /** A task as ClickUp sent it back after a change. */
  const replaceTask = useCallback((task: ClickupTask) => setTasks((list) => (list ? list.map((t) => (t.id === task.id ? task : t)) : list)), []);

  /** The newest project made from each task. */
  const projectByTask = useMemo(() => {
    const m = new Map<string, BatchJob>();
    for (const job of projects) {
      const id = job.clickup?.taskId;
      if (!id) continue;
      const had = m.get(id);
      if (!had || (job.updatedAt ?? job.createdAt ?? 0) > (had.updatedAt ?? had.createdAt ?? 0)) m.set(id, job);
    }
    return m;
  }, [projects]);

  /** Tells an open project its task moved or was logged. */
  const tellProject = useCallback(
    (task: ClickupTask, logged: boolean) => {
      const job = projectByTask.get(task.id);
      if (!job?.clickup) return;
      const clickup: ProjectClickup = { ...job.clickup, status: task.status, statusColor: task.statusColor, ...(logged ? { loggedAt: Date.now() } : {}) };
      window.dispatchEvent(new CustomEvent(CLICKUP_CHANGED_EVENT, { detail: { jobId: job.id, clickup } }));
    },
    [projectByTask]
  );

  const statusOrder = useMemo(() => {
    const order = statuses.map((s) => s.status);
    for (const t of tasks ?? []) if (!order.includes(t.status)) order.push(t.status);
    return order;
  }, [statuses, tasks]);
  const statusColor = useCallback(
    (status: string) => statuses.find((s) => s.status === status)?.color || (tasks ?? []).find((t) => t.status === status)?.statusColor || '',
    [statuses, tasks]
  );

  const inView = useCallback(
    (t: ClickupTask, v: View) => {
      const done = isDoneStatus(t.status);
      if (v === 'all') return true;
      if (done) return false;
      if (v === 'week') return Boolean(t.due) && t.due <= addDays(today(), 7);
      if (v === 'noscript') return !hasScript(t);
      if (v === 'unlogged') {
        const job = projectByTask.get(t.id);
        return Boolean(job && jobStage(job).kind === 'dubbed' && !job.clickup?.loggedAt);
      }
      return true;
    },
    [projectByTask]
  );
  const viewCounts = useMemo(() => {
    const c = new Map<View, number>();
    for (const v of VIEWS) c.set(v.id, (tasks ?? []).filter((t) => inView(t, v.id)).length);
    return c;
  }, [tasks, inView]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (tasks ?? []).filter(
      (t) =>
        inView(t, view) &&
        (!q || [t.name, t.englishTitle, t.localTitle, t.thumbnailText, t.link, t.kind, t.status, t.id].some((s) => String(s || '').toLowerCase().includes(q)))
    );
    const cmp = (a: ClickupTask, b: ClickupTask) => {
      if (sort.key === 'name') return sort.dir * (a.englishTitle || a.name).localeCompare(b.englishTitle || b.name);
      if (sort.key === 'status') return sort.dir * (statusOrder.indexOf(a.status) - statusOrder.indexOf(b.status));
      return sort.dir * (a.due || '9999').localeCompare(b.due || '9999');
    };
    return list.sort(cmp);
  }, [tasks, view, query, sort, inView, statusOrder]);

  /** Rows in screen order, under status headers (furthest along first) or flat. */
  const groups = useMemo(() => {
    if (groupBy === 'none') return [{ status: '', rows: shown }];
    const by = new Map<string, ClickupTask[]>();
    for (const t of shown) by.set(t.status, [...(by.get(t.status) ?? []), t]);
    return [...statusOrder]
      .reverse()
      .filter((s) => by.has(s))
      .map((s) => ({ status: s, rows: by.get(s)! }));
  }, [shown, groupBy, statusOrder]);
  /** The view's tasks by status, for the bar on top. */
  const barParts = useMemo(
    () =>
      [...statusOrder]
        .reverse()
        .map((status) => ({ status, count: shown.filter((t) => t.status === status).length, color: statusColor(status) || '#87909e' }))
        .filter((x) => x.count > 0),
    [statusOrder, shown, statusColor]
  );
  const flat = useMemo(() => groups.flatMap((g) => g.rows), [groups]);

  // Always one row in hand while there are rows.
  useEffect(() => {
    if (!flat.length) return;
    if (!curId || !flat.some((t) => t.id === curId)) setCurId(flat[0].id);
  }, [flat, curId]);
  const cur = useMemo(() => (tasks ?? []).find((t) => t.id === curId) ?? null, [tasks, curId]);

  // The row in hand stays on screen.
  useEffect(() => {
    if (!curId) return;
    tableRef.current?.querySelector(`[data-task="${CSS.escape(curId)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [curId]);

  const togglePick = useCallback(
    (id: string, range = false) => {
      setPicked((prev) => {
        const next = new Set(prev);
        if (range && lastPick) {
          const a = flat.findIndex((t) => t.id === lastPick);
          const b = flat.findIndex((t) => t.id === id);
          if (a >= 0 && b >= 0) {
            for (const t of flat.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(t.id);
            return next;
          }
        }
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
      setLastPick(id);
    },
    [flat, lastPick]
  );
  const shownPicked = useMemo(() => flat.filter((t) => picked.has(t.id)), [flat, picked]);
  const allPicked = flat.length > 0 && shownPicked.length === flat.length;

  const move = (step: number) => {
    if (!flat.length) return;
    const i = flat.findIndex((t) => t.id === curId);
    setCurId(flat[Math.max(0, Math.min(flat.length - 1, (i < 0 ? 0 : i) + step))].id);
  };

  // Keyboard first. Keys typed into a box are the box's.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e: KeyboardEvent) => {
    if (paused || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') {
      if (typing(e.target)) {
        (e.target as HTMLElement).blur();
        return;
      }
      e.preventDefault();
      if (picked.size) setPicked(new Set());
      else onClose();
      return;
    }
    if (typing(e.target)) return;
    const k = e.key;
    if (k === 'j' || k === 'ArrowDown') move(1);
    else if (k === 'k' || k === 'ArrowUp') move(-1);
    else if (k === 'x' && curId) togglePick(curId);
    else if (k === ' ') setPanel((p) => !p);
    else if (k === 'Enter' && cur) onOpenTask(cur);
    else if (k === '/') searchRef.current?.focus();
    else if (k === 'e' && cur) {
      setPanel(true);
      setTab('fields');
      setEditKey((n) => n + 1);
    } else if (k === 'c' && cur) {
      setPanel(true);
      setTab('comments');
      setTimeout(() => commentRef.current?.focus(), 30);
    } else if (k === 'l' && cur) {
      setPanel(true);
      setTab('logs');
    } else if (k === 't' && cur) {
      setPanel(true);
      setTab('time');
    } else return;
    e.preventDefault();
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const sortBy = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 }));
  const sortHead = (k: SortKey, label: string) => (
    <th className="px-2 text-left font-medium whitespace-nowrap">
      <button type="button" onClick={() => sortBy(k)} className={`inline-flex items-center gap-1 cursor-default hover:text-slate-200 ${sort.key === k ? 'text-slate-200' : ''}`}>
        {label}
        {sort.key === k && (sort.dir === 1 ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
      </button>
    </th>
  );

  const wide = !panel; // People and Logged come back when the panel hides.
  const grouped = groupBy === 'status';
  // A narrow window keeps the title and the day; the panel has the rest.
  const extra = panel ? 'max-lg:hidden' : 'max-md:hidden';
  // Under status headers the Status column would only say the same again.
  const cols = 6 + (grouped ? 0 : 1) + (wide ? 2 : 0);
  const statusOptions: SelectOption[] = statusOrder.map((s) => ({ value: s, label: s, color: statusColor(s) || undefined }));

  return (
    <ToolWindow
      onClose={onClose}
      title="ClickUp"
      subtitle={`Monthly Calendar · ${tasks ? `${tasks.length} tasks` : 'reading…'}`}
      icon={ListChecks}
      tone="indigo"
      widthClassName="max-w-[96rem]"
      heightClassName="h-[90vh]"
      bodyScrolls={false}
      headerExtra={
        <div className="flex items-center gap-1.5">
          <label className="h-8 w-[15rem] px-2.5 rounded-lg border border-edge bg-slate-950/60 flex items-center gap-2 text-slate-500 focus-within:border-indigo-500/60">
            <Search className="w-3.5 h-3.5 shrink-0" />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find task, link, title…"
              spellCheck={false}
              className="min-w-0 flex-1 bg-transparent text-[12.5px] text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            {query ? (
              <button type="button" onClick={() => setQuery('')} aria-label="Clear" className="text-slate-500 hover:text-slate-200 cursor-default">
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <Kbd>/</Kbd>
            )}
          </label>
          <button
            type="button"
            onClick={() => setPanel((p) => !p)}
            title={panel ? 'Hide the task panel (Space)' : 'Show the task panel (Space)'}
            aria-label={panel ? 'Hide the task panel' : 'Show the task panel'}
            className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-default ${panel ? 'bg-indigo-500/15 text-indigo-200' : 'text-slate-400 hover:text-white hover:bg-white/5'}`}
          >
            {panel ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={loading}
            title="Read ClickUp again"
            aria-label="Read ClickUp again"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5 disabled:opacity-50 cursor-default"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      }
      footer={
        <div className="w-full flex items-center gap-3.5 text-[11.5px] text-slate-500 flex-wrap">
          <span className="inline-flex items-center gap-1">
            <Kbd>J</Kbd>
            <Kbd>K</Kbd> move
          </span>
          <span className="inline-flex items-center gap-1">
            <Kbd>X</Kbd> pick
          </span>
          <span className="inline-flex items-center gap-1">
            <Kbd>Space</Kbd> panel
          </span>
          <span className="inline-flex items-center gap-1">
            <Kbd>E</Kbd> edit
          </span>
          <span className="inline-flex items-center gap-1">
            <Kbd>C</Kbd> comment
          </span>
          <span className="inline-flex items-center gap-1">
            <Kbd>Enter</Kbd> open
          </span>
          <span className="flex-1" />
          <span>
            {flat.length} shown{readAt ? ` · read ${ago(readAt)}${ago(readAt) === 'just now' ? '' : ' ago'}` : ''}
          </span>
        </div>
      }
    >
      <div className="flex-1 min-h-0 flex flex-col">
        {/* Views */}
        <div className="shrink-0 px-5 pt-4 pb-2.5 border-b border-edge">
          <StatusBar parts={barParts} />
          <div className="mt-2.5 flex items-center gap-1 overflow-x-auto [scrollbar-width:none]">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setView(v.id)}
                aria-pressed={view === v.id}
                className={`shrink-0 h-7 px-2.5 rounded-lg text-[12px] whitespace-nowrap transition-colors cursor-default flex items-center gap-1.5 ${
                  view === v.id ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
                }`}
              >
                {v.label} <span className="min-w-[3ch] text-left text-[11.5px] text-slate-500 tabular-nums">{tasks ? viewCounts.get(v.id) : ''}</span>
              </button>
            ))}
            <span className="flex-1" />
            <span className="shrink-0 flex items-center gap-2">
              <span className="text-[12px] text-slate-500">Group by</span>
              <Select
                value={groupBy}
                onChange={(v) => {
                  setGroupBy(v as 'status' | 'none');
                  // The Status column goes with the grouping: sort by day again.
                  if (v === 'status' && sort.key === 'status') setSort({ key: 'due', dir: 1 });
                }}
                options={[
                  { value: 'status', label: 'Status' },
                  { value: 'none', label: 'None' },
                ]}
                segmented
                size="sm"
                ariaLabel="Group by"
              />
            </span>
          </div>
        </div>

        <div className="flex-1 min-h-0 flex">
          {/* Table */}
          <div className="relative flex-1 min-w-0 flex flex-col">
            {/* Over the tasks' foot while there are some: read again behind them, a failure pushed them down */}
            {error && (
              <div role="alert" className={`${tasks ? 'absolute z-20 inset-x-5 bottom-3 bg-[#25211a] shadow-xl shadow-black/50' : 'absolute inset-x-5 top-3 bg-amber-400/[0.05]'} flex items-center gap-3 rounded-xl border border-amber-400/20 px-3 py-2.5`}>
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-300" />
                <span className="min-w-0 flex-1 text-[12.5px] text-slate-300 truncate" title={error}>
                  {error}
                </span>
                <button
                  type="button"
                  onClick={() => void load(true)}
                  disabled={loading}
                  className="shrink-0 h-8 px-3 rounded-lg border border-edge bg-white/[0.03] hover:bg-white/[0.07] text-[12px] font-medium text-slate-200 disabled:opacity-50 cursor-default"
                >
                  {loading ? 'Trying…' : 'Try again'}
                </button>
              </div>
            )}
            <div ref={tableRef} className={`flex-1 min-h-0 overflow-auto [scrollbar-width:thin] flex flex-col ${error && tasks ? 'pb-20' : ''}`}>
              {!tasks && !error && <TasksLoading />}
              {tasks && flat.length === 0 && (
                <TasksEmpty searching={Boolean(query.trim())}>{query.trim() ? `No task matches "${query.trim()}".` : 'Nothing in this view.'}</TasksEmpty>
              )}
              {tasks && flat.length > 0 && (
                <table className="w-full border-separate border-spacing-0 text-[12.5px]">
                  <thead className="sticky top-0 z-10 bg-slate-900 text-[11.5px] text-slate-500">
                    <tr className="h-8">
                      <th className="w-9 pl-5 pr-1 text-left">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={allPicked}
                          aria-label="Pick every task shown"
                          onClick={() => setPicked(allPicked ? new Set() : new Set(flat.map((t) => t.id)))}
                          className={`w-[15px] h-[15px] rounded border-[1.5px] flex items-center justify-center cursor-default ${allPicked ? 'bg-indigo-500 border-indigo-500 text-white' : 'border-slate-600 hover:border-slate-400'}`}
                        >
                          {allPicked && <Check className="w-2.5 h-2.5" strokeWidth={3.5} />}
                        </button>
                      </th>
                      {sortHead('name', 'Task')}
                      {!grouped && sortHead('status', 'Status')}
                      <th className={`px-2 text-left font-medium ${extra}`}>Type</th>
                      {sortHead('due', 'Due')}
                      <th className={`px-2 text-left font-medium ${extra}`}>Script</th>
                      {wide && <th className={`px-2 text-left font-medium ${extra}`}>People</th>}
                      <th className={`px-2 text-left font-medium whitespace-nowrap ${extra}`}>In Dhvani</th>
                      {wide && <th className={`px-2 pr-5 text-left font-medium ${extra}`}>Logged</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {groups.map((g) => (
                      <React.Fragment key={g.status || 'all'}>
                        {g.status && (
                          <tr>
                            <td colSpan={cols} className="sticky top-8 z-[5] h-9 pl-5 bg-slate-900 text-[12px] font-semibold text-slate-300">
                              <StatusName status={g.status} color={statusColor(g.status)} />
                              <span className="ml-2 font-normal text-slate-500 tabular-nums">{g.rows.length}</span>
                            </td>
                          </tr>
                        )}
                        {g.rows.map((t) => {
                          const isCur = t.id === curId;
                          const isPicked = picked.has(t.id);
                          const job = projectByTask.get(t.id);
                          return (
                            <tr
                              key={t.id}
                              data-task={t.id}
                              onClick={() => setCurId(t.id)}
                              onDoubleClick={() => onOpenTask(t)}
                              // Clear of the sticky headers when the keys move up to it.
                              className={`h-10 scroll-mt-[4.25rem] cursor-default transition-colors ${isPicked ? 'bg-indigo-500/[0.12]' : isCur ? 'bg-white/[0.06]' : 'hover:bg-white/[0.03]'}`}
                            >
                              <td className={`pl-5 pr-1 ${isCur ? 'shadow-[inset_2px_0_0_var(--color-indigo-500)]' : ''}`}>
                                <button
                                  type="button"
                                  role="checkbox"
                                  aria-checked={isPicked}
                                  aria-label={`Pick ${t.englishTitle || t.name}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    togglePick(t.id, e.shiftKey);
                                  }}
                                  className={`w-[15px] h-[15px] rounded border-[1.5px] flex items-center justify-center cursor-default ${isPicked ? 'bg-indigo-500 border-indigo-500 text-white' : 'border-slate-600 hover:border-slate-400'}`}
                                >
                                  {isPicked && <Check className="w-2.5 h-2.5" strokeWidth={3.5} />}
                                </button>
                              </td>
                              <td className="px-2 max-w-0 w-full">
                                <span className="flex items-center gap-2.5">
                                  <PlatformTile platform={t.video.platform} linked={Boolean(t.video.id)} small />
                                  <span className="min-w-0 truncate leading-6 font-medium text-slate-100" title={t.localTitle ? `${t.name}\n${t.localTitle}` : t.name}>
                                    {t.englishTitle || t.name}
                                    {t.localTitle && <span className="font-normal text-slate-500"> · {t.localTitle}</span>}
                                  </span>
                                </span>
                              </td>
                              {!grouped && (
                                <td className="px-2 text-[12px] text-slate-300">
                                  <StatusName status={t.status} color={t.statusColor} />
                                </td>
                              )}
                              <td className={`px-2 whitespace-nowrap text-[12px] text-slate-400 ${extra}`}>{kindOf(t)}</td>
                              <td className="px-2">
                                <DueMark due={t.due} />
                              </td>
                              <td className={`px-2 ${extra}`}>
                                <ScriptMark task={t} />
                              </td>
                              {wide && (
                                <td className={`px-2 ${extra}`}>
                                  <span className="flex -space-x-1.5">
                                    {taskPeople(t)
                                      .slice(0, 3)
                                      .map((a) => (
                                        <Avatar key={a.name} person={a} title={a.roles.length ? `${a.name}: ${a.roles.join(', ')}` : a.name} className="ring-2 ring-slate-900" />
                                      ))}
                                  </span>
                                </td>
                              )}
                              <td className={`px-2 whitespace-nowrap text-[12px] ${extra}`}>
                                {job ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onOpenProject(job.id);
                                    }}
                                    title="Open the project"
                                    className="hover:underline cursor-default"
                                  >
                                    <ProjectCell job={job} />
                                  </button>
                                ) : (
                                  <ProjectCell />
                                )}
                              </td>
                              {wide && (
                                <td className={`px-2 pr-5 whitespace-nowrap text-[12px] ${extra}`}>
                                  <LoggedCell job={job} />
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            {shownPicked.length > 0 && (
              <BatchBar
                tasks={shownPicked}
                statuses={statusOptions}
                onDone={(changed, logged) => {
                  for (const t of changed) {
                    replaceTask(t);
                    tellProject(t, logged);
                  }
                }}
                onClear={() => setPicked(new Set())}
              />
            )}
          </div>

          {/* Task panel */}
          {panel && (
            <aside className="w-[clamp(18rem,30%,26rem)] shrink-0 border-l border-edge bg-slate-950/40 flex flex-col min-h-0">
              {cur ? (
                <TaskPanel
                  key={cur.id}
                  task={cur}
                  job={projectByTask.get(cur.id)}
                  statuses={statusOptions}
                  tab={tab}
                  onTab={setTab}
                  editKey={editKey}
                  commentRef={commentRef}
                  onChanged={(t, logged) => {
                    replaceTask(t);
                    tellProject(t, logged);
                  }}
                  onOpenTask={() => onOpenTask(cur)}
                  onOpenProject={onOpenProject}
                  onHide={() => setPanel(false)}
                />
              ) : (
                <p className="p-4 text-[12.5px] text-slate-500">Pick a task on the left.</p>
              )}
            </aside>
          )}
        </div>
      </div>
    </ToolWindow>
  );
};

/* ── Many tasks at once ───────────────────────────────────────────────────── */

const BatchBar: React.FC<{
  tasks: ClickupTask[];
  statuses: SelectOption[];
  onDone: (changed: ClickupTask[], logged: boolean) => void;
  onClear: () => void;
}> = ({ tasks, statuses, onDone, onClear }) => {
  const [mode, setMode] = useState<null | 'move' | 'log'>(null);
  const [moveTo, setMoveTo] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const run = async (what: 'move' | 'log') => {
    const changed: ClickupTask[] = [];
    const failed: string[] = [];
    for (let i = 0; i < tasks.length; i += 1) {
      const t = tasks[i];
      setBusy(`${i + 1} of ${tasks.length}`);
      try {
        const r = what === 'move' ? await logToClickup(t.id, '', moveTo) : await logToClickup(t.id, text.trim());
        changed.push(r.task);
      } catch (e: any) {
        failed.push(`${t.englishTitle || t.name}: ${e?.message || 'failed'}`);
      }
    }
    setBusy(null);
    onDone(changed, what === 'log');
    const done = what === 'move' ? `${changed.length} moved to ${moveTo}` : `${changed.length} logged`;
    setNote(failed.length ? `${done}; ${failed.length} not: ${failed[0]}` : done);
    setMode(null);
    setText('');
  };

  const btn = 'h-7 px-2.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-[12px] text-slate-200 inline-flex items-center gap-1.5 cursor-default disabled:opacity-40';
  const pri = 'h-7 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-default disabled:opacity-40';
  return (
    <div className="absolute left-1/2 -translate-x-1/2 bottom-3 z-20 max-w-[calc(100%-1.5rem)] flex flex-col items-center gap-1.5">
      {note && (
        <div className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-[12px] text-slate-300 shadow-lg shadow-black/50 max-w-full truncate" title={note}>
          {note}
        </div>
      )}
      <div className="flex items-center gap-1.5 pl-3 pr-1.5 py-1.5 rounded-xl border border-slate-700 bg-slate-900 shadow-2xl shadow-black/60 whitespace-nowrap">
        <span className="text-[12.5px] font-semibold text-white mr-1">{tasks.length} picked</span>
        {busy ? (
          <span className="flex items-center gap-2 text-[12px] text-slate-300 px-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> {busy}
          </span>
        ) : mode === 'move' ? (
          <>
            <Select value={moveTo} onChange={setMoveTo} options={statuses} placeholder="Status…" size="sm" ariaLabel="Move to" menuWidth={220} />
            <button type="button" className={pri} disabled={!moveTo} onClick={() => void run('move')}>
              Move {tasks.length}
            </button>
            <button type="button" className={btn} onClick={() => setMode(null)}>
              Cancel
            </button>
          </>
        ) : mode === 'log' ? (
          <>
            <input
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && text.trim() && void run('log')}
              placeholder="A line for each task's Logs"
              className="w-[18rem] h-7 px-2.5 rounded-lg bg-slate-950/60 border border-edge text-[12.5px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500/60"
            />
            <button type="button" className={pri} disabled={!text.trim()} onClick={() => void run('log')}>
              Log {tasks.length}
            </button>
            <button type="button" className={btn} onClick={() => setMode(null)}>
              Cancel
            </button>
          </>
        ) : (
          <>
            <button type="button" className={btn} onClick={() => (setNote(null), setMode('log'))}>
              Log to ClickUp…
            </button>
            <button type="button" className={btn} onClick={() => (setNote(null), setMoveTo(''), setMode('move'))}>
              Move to…
            </button>
          </>
        )}
        <button type="button" onClick={onClear} disabled={Boolean(busy)} title="Clear the picks (Esc)" aria-label="Clear the picks" className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5 cursor-default disabled:opacity-40">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

/* ── One task in full ─────────────────────────────────────────────────────── */

const TaskPanel: React.FC<{
  task: ClickupTask;
  job?: BatchJob;
  statuses: SelectOption[];
  tab: Tab;
  onTab: (t: Tab) => void;
  editKey: number;
  commentRef: React.RefObject<HTMLTextAreaElement | null>;
  onChanged: (task: ClickupTask, logged: boolean) => void;
  onOpenTask: () => void;
  onOpenProject: (id: string) => void;
  onHide: () => void;
}> = ({ task, job, statuses, tab, onTab, editKey, commentRef, onChanged, onOpenTask, onOpenProject, onHide }) => {
  const [moveTo, setMoveTo] = useState(task.status);
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [comments, setComments] = useState<ClickupComment[] | null>(null);
  const [time, setTime] = useState<ClickupTime | null>(null);

  useEffect(() => {
    setMoveTo(task.status);
  }, [task.status]);

  // Comments and time are read when their tab is shown.
  useEffect(() => {
    if (tab === 'comments' && comments === null)
      readTaskComments(task.id)
        .then((r) => setComments(r.comments))
        .catch((e) => setError(e?.message || 'Comments could not be read.'));
    if (tab === 'time' && time === null)
      readTaskTime(task.id)
        .then(setTime)
        .catch((e) => setError(e?.message || 'Time could not be read.'));
  }, [tab, task.id, comments, time]);

  const doMove = async () => {
    setMoving(true);
    setError(null);
    try {
      const r = await logToClickup(task.id, '', moveTo);
      onChanged(r.task, false);
    } catch (e: any) {
      setError(e?.message || 'ClickUp did not move the task.');
    } finally {
      setMoving(false);
    }
  };

  const people = taskPeople(task);
  const tabs: { id: Tab; label: string }[] = [
    { id: 'fields', label: 'Fields' },
    { id: 'comments', label: comments ? `Comments ${comments.length}` : 'Comments' },
    { id: 'logs', label: 'Logs' },
    { id: 'time', label: task.timeSpent ? `Time ${hm(task.timeSpent)}` : 'Time' },
  ];

  return (
    <>
      <div className="shrink-0 p-4 border-b border-edge">
        <div className="flex items-start gap-3">
          <PlatformTile platform={task.video.platform} linked={Boolean(task.video.id)} />
          <span className="min-w-0 flex-1">
            <h3 className="text-[14.5px] font-semibold text-white leading-snug">{task.englishTitle || task.name}</h3>
            {task.localTitle && <p className="mt-0.5 text-[12.5px] leading-5 text-slate-400">{task.localTitle}</p>}
          </span>
          <span className="shrink-0 -mr-1.5 flex">
            <button type="button" onClick={() => openOutside(task.url)} title="Open in ClickUp" aria-label="Open in ClickUp" className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5 cursor-default">
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={onHide} title="Hide the panel (Space)" aria-label="Hide the panel" className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5 cursor-default">
              <X className="w-3.5 h-3.5" />
            </button>
          </span>
        </div>
        <div className="mt-2.5 flex items-center gap-x-3.5 gap-y-1.5 flex-wrap text-[12px] text-slate-400">
          <span>
            {kindOf(task)}
            {task.language && ` · ${task.language}`}
          </span>
          <DueMark due={task.due} />
          <ScriptMark task={task} />
          {people.length > 0 && (
            <span className="flex -space-x-1.5">
              {people.map((a) => (
                <Avatar key={a.name} person={a} title={a.roles.length ? `${a.name}: ${a.roles.join(', ')}` : a.name} className="ring-2 ring-slate-900" />
              ))}
            </span>
          )}
        </div>
        <div className="mt-2.5 flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenTask}
            className="flex-1 h-8 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[12.5px] font-semibold cursor-default"
          >
            {job ? 'Open again' : 'Open in Dhvani'}
          </button>
          {job && (
            <button type="button" onClick={() => onOpenProject(job.id)} className="h-8 px-3 rounded-lg border border-slate-700 hover:bg-slate-800 text-[12.5px] text-slate-200 cursor-default">
              Open project
            </button>
          )}
        </div>
        <div className="mt-2 flex items-center gap-1.5">
          <span className="text-[12px] text-slate-500 shrink-0">Status</span>
          <Select value={moveTo} onChange={setMoveTo} options={statuses} size="sm" ariaLabel="Move to status" className="flex-1 min-w-0" menuWidth={240} />
          {moveTo !== task.status && (
            <button
              type="button"
              onClick={() => void doMove()}
              disabled={moving}
              className="h-7 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-default"
            >
              {moving && <Loader2 className="w-3 h-3 animate-spin" />}
              Move
            </button>
          )}
        </div>
        {error && <p className="mt-2 text-[12px] text-rose-300">{error}</p>}
      </div>

      <div className="shrink-0 flex gap-1 px-3 py-2 border-b border-edge" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => onTab(t.id)}
            className={`flex-1 h-7 px-1 rounded-lg text-[12px] whitespace-nowrap transition-colors cursor-default ${tab === t.id ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto [scrollbar-width:thin]">
        {tab === 'fields' && <FieldsTab task={task} editKey={editKey} onChanged={(t) => onChanged(t, false)} />}
        {tab === 'comments' && (
          <CommentsTab task={task} comments={comments} commentRef={commentRef} onComments={setComments} />
        )}
        {tab === 'logs' && <LogsTab task={task} statuses={statuses} onChanged={(t) => onChanged(t, true)} />}
        {tab === 'time' && <TimeTab task={task} time={time} onTime={setTime} />}
      </div>
    </>
  );
};

/** Fields, edited in place: click (or E) to edit, Enter saves to ClickUp, Esc leaves it. */
const FieldsTab: React.FC<{ task: ClickupTask; editKey: number; onChanged: (t: ClickupTask) => void }> = ({ task, editKey, onChanged }) => {
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showEmpty, setShowEmpty] = useState(false);
  const fields = task.fields ?? [];
  // Empty fields wait behind one button: the list carries many (other languages, planning columns).
  const empty = (f: ClickupField) => !f.text.trim();
  const visible = fields.filter((f) => showEmpty || !empty(f) || f.id === editing);
  const hidden = fields.filter(empty);

  const start = (f: ClickupField) => {
    if (!f.editable || f.type === 'drop_down' || saving) return;
    setEditing(f.id);
    setDraft(f.text);
    setError(null);
  };
  // E: the first field that can be edited.
  useEffect(() => {
    if (!editKey) return;
    const first = visible.find((f) => f.editable && f.type !== 'drop_down');
    if (first) start(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editKey]);

  const save = async (f: ClickupField, value: string) => {
    setSaving(true);
    setError(null);
    try {
      const r = await setTaskField(task.id, f.id, value);
      onChanged(r.task);
      setEditing(null);
    } catch (e: any) {
      setError(e?.message || 'ClickUp did not take the change.');
    } finally {
      setSaving(false);
    }
  };

  if (!fields.length) return <p className="p-4 text-[12.5px] text-slate-500">This task has no custom fields.</p>;
  return (
    <div className="px-4 py-2">
      {visible.map((f) => {
        const isEditing = editing === f.id;
        const isLink = /^https?:\/\//.test(f.text);
        return (
          <div key={f.id} className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-2 py-1.5 border-b border-edge/60 last:border-0 items-start">
            <span className="text-[12px] text-slate-500 pt-1 break-words">{f.name}</span>
            {f.editable && f.type === 'drop_down' ? (
              <Select
                value={f.options?.find((o) => o.name === f.text)?.id ?? ''}
                onChange={(v) => void save(f, v)}
                options={(f.options ?? []).map((o) => ({ value: o.id, label: o.name, color: o.color || undefined }))}
                placeholder="—"
                disabled={saving}
                size="sm"
                ariaLabel={f.name}
              />
            ) : isEditing ? (
              <textarea
                autoFocus
                value={draft}
                disabled={saving}
                rows={Math.min(8, Math.max(1, draft.split('\n').length))}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (draft !== f.text) void save(f, draft);
                    else setEditing(null);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    setEditing(null);
                  }
                }}
                onBlur={() => !saving && setEditing(null)}
                className="w-full px-2 py-1 rounded-md bg-indigo-500/[0.06] border border-indigo-500/55 text-[12.5px] text-slate-100 focus:outline-none resize-none"
              />
            ) : (
              <span className="min-w-0 flex items-start gap-1.5">
                <button
                  type="button"
                  onClick={() => start(f)}
                  disabled={!f.editable}
                  title={f.editable ? 'Click to edit' : 'Cannot be changed from Dhvani'}
                  className={`min-w-0 flex-1 text-left px-1.5 py-1 -mx-1.5 rounded-md text-[12.5px] cursor-default ${f.editable ? 'hover:bg-white/[0.04]' : ''} ${
                    isLink ? 'text-indigo-300 truncate' : f.text ? 'text-slate-100 whitespace-pre-wrap break-words' : 'text-slate-600'
                  }`}
                >
                  {f.text ? (f.text.length > 400 ? `${f.text.slice(0, 400)}…` : f.text) : '—'}
                </button>
                {isLink && (
                  <button type="button" onClick={() => openOutside(f.text)} title="Open the link" aria-label="Open the link" className="mt-0.5 w-6 h-6 shrink-0 rounded-md flex items-center justify-center text-slate-500 hover:text-white hover:bg-white/5 cursor-default">
                    <ExternalLink className="w-3 h-3" />
                  </button>
                )}
              </span>
            )}
          </div>
        );
      })}
      {hidden.length > 0 && (
        <button type="button" onClick={() => setShowEmpty((s) => !s)} className="mt-2 text-[12px] text-slate-400 hover:text-slate-200 cursor-default">
          {showEmpty ? 'Hide' : 'Show'} {hidden.length} empty {hidden.length === 1 ? 'field' : 'fields'}
        </button>
      )}
      <p className="mt-3 text-[11.5px] text-slate-500 flex items-center gap-1 flex-wrap">
        <Kbd>E</Kbd> edit · <Kbd>Enter</Kbd> saves to ClickUp · <Kbd>Shift</Kbd>+<Kbd>Enter</Kbd> new line · <Kbd>Esc</Kbd> leave
      </p>
      {/* Last, so that they move nothing */}
      {saving && (
        <p className="mt-2 text-[12px] text-slate-400 flex items-center gap-2">
          <Loader2 className="w-3 h-3 animate-spin" /> Saving to ClickUp…
        </p>
      )}
      {error && <p className="mt-2 text-[12px] text-rose-300">{error}</p>}
    </div>
  );
};

const CommentsTab: React.FC<{
  task: ClickupTask;
  comments: ClickupComment[] | null;
  commentRef: React.RefObject<HTMLTextAreaElement | null>;
  onComments: (c: ClickupComment[]) => void;
}> = ({ task, comments, commentRef, onComments }) => {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [comments]);

  const send = async () => {
    if (!text.trim()) return;
    setSending(true);
    setError(null);
    try {
      const r = await addTaskComment(task.id, text.trim());
      onComments(r.comments);
      setText('');
    } catch (e: any) {
      setError(e?.message || 'ClickUp did not take the comment.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col">
      {comments === null && (
        <p className="p-4 text-[12.5px] text-slate-500 flex items-center gap-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading comments…
        </p>
      )}
      {comments?.length === 0 && <p className="p-4 text-[12.5px] text-slate-500">No comments yet.</p>}
      {comments?.map((c) => (
        <div key={c.id} className="px-4 py-2.5 border-b border-edge/70">
          <div className="flex items-center gap-1.5 text-[11.5px] text-slate-500">
            <Avatar person={{ initials: c.initials.slice(0, 2), color: c.color }} />
            <span className="font-semibold text-slate-200">{c.user}</span>· {ago(c.at)}
          </div>
          <p className="mt-1 text-[12.5px] text-slate-100 whitespace-pre-wrap break-words">{c.text}</p>
        </div>
      ))}
      <div ref={endRef} />
      <div className="p-3">
        <textarea
          ref={commentRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void send();
            }
          }}
          rows={3}
          placeholder="Write a comment…"
          className="w-full px-2.5 py-2 rounded-lg bg-slate-950/60 border border-edge text-[12.5px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500/60 resize-none"
        />
        <div className="mt-1.5 flex items-center gap-2">
          <span className="text-[11.5px] text-slate-500 flex items-center gap-1">
            <Kbd>Ctrl</Kbd>
            <Kbd>Enter</Kbd> sends
          </span>
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => void send()}
            disabled={!text.trim() || sending}
            className="h-7 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-default"
          >
            {sending ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
            Comment
          </button>
        </div>
        {error && <p className="mt-2 text-[12px] text-rose-300">{error}</p>}
      </div>
    </div>
  );
};

const KEEP = '__keep__';

const LogsTab: React.FC<{ task: ClickupTask; statuses: SelectOption[]; onChanged: (t: ClickupTask) => void }> = ({ task, statuses, onChanged }) => {
  const [text, setText] = useState('');
  const [moveTo, setMoveTo] = useState(KEEP);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lines = task.logs.split('\n').filter(Boolean);

  const log = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await logToClickup(task.id, text.trim(), moveTo !== KEEP ? moveTo : undefined);
      onChanged(r.task);
      setText('');
      setMoveTo(KEEP);
    } catch (e: any) {
      setError(e?.message || 'ClickUp did not take the log.');
    } finally {
      setBusy(false);
    }
  };

  if (!task.logsFieldId) return <p className="p-4 text-[12.5px] text-slate-500">This task has no Logs field.</p>;
  return (
    <div className="px-4 py-3">
      <div className="flex gap-1.5">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && text.trim() && void log()}
          placeholder="Add a line on top…"
          className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-slate-950/60 border border-edge text-[12.5px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500/60"
        />
        <button
          type="button"
          onClick={() => void log()}
          disabled={(!text.trim() && moveTo === KEEP) || busy}
          className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-default"
        >
          {busy && <Loader2 className="w-3 h-3 animate-spin" />}
          Log
        </button>
      </div>
      <div className="mt-1.5 flex items-center gap-1.5">
        <span className="text-[12px] text-slate-500 shrink-0">And move to</span>
        <Select value={moveTo} onChange={setMoveTo} options={[{ value: KEEP, label: 'Keep the status' }, ...statuses]} size="sm" ariaLabel="And move to" className="flex-1 min-w-0" menuWidth={240} />
      </div>
      <p className="mt-3 mb-1 flex items-baseline gap-2 text-[12px] text-slate-300">
        <span className="shrink-0 font-semibold">Logs · newest first</span>
        {error && <span role="alert" className="min-w-0 truncate text-rose-300" title={error}>{error}</span>}
      </p>
      {lines.length === 0 && <p className="text-[12.5px] text-slate-500">Nothing logged yet.</p>}
      {lines.map((l, i) => (
        <p key={i} className="py-1 border-b border-edge/60 last:border-0 text-[12.5px] text-slate-200 break-words">
          {l}
        </p>
      ))}
    </div>
  );
};

const TimeTab: React.FC<{ task: ClickupTask; time: ClickupTime | null; onTime: (t: ClickupTime) => void }> = ({ task, time, onTime }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const runningHere = time?.running && time.running.taskId === task.id ? time.running : null;
  const runningElsewhere = time?.running && time.running.taskId !== task.id ? time.running : null;
  useEffect(() => {
    if (!runningHere) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [runningHere]);

  const timer = async (action: 'start' | 'stop') => {
    setBusy(true);
    setError(null);
    try {
      onTime(await setTaskTimer(task.id, action));
    } catch (e: any) {
      setError(e?.message || 'ClickUp did not take the timer.');
    } finally {
      setBusy(false);
    }
  };

  if (!time)
    return (
      <p className="p-4 text-[12.5px] text-slate-500 flex items-center gap-2">
        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading time…
      </p>
    );
  const mine = time.entries.filter((e) => !e.running);
  return (
    <div className="px-4 py-3">
      <div className="rounded-xl border border-edge bg-slate-900 p-3">
        <div className="flex items-center gap-2">
          {runningHere && <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />}
          <span className="font-mono tabular-nums text-[18px] text-white">{runningHere ? hms(now - runningHere.start) : hms(0)}</span>
          <span className="flex-1" />
          {runningHere ? (
            <button type="button" onClick={() => void timer('stop')} disabled={busy} className="h-7 px-3 rounded-lg border border-slate-700 hover:bg-slate-800 text-[12px] text-slate-200 inline-flex items-center gap-1.5 cursor-default disabled:opacity-40">
              <Square className="w-3 h-3" /> Stop
            </button>
          ) : (
            <button type="button" onClick={() => void timer('start')} disabled={busy} className="h-7 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-default disabled:opacity-40">
              <Play className="w-3 h-3" /> Start timer
            </button>
          )}
        </div>
        <p className={`mt-1 text-[11.5px] ${error ? 'truncate text-rose-300' : 'text-slate-500'}`} role={error ? 'alert' : undefined} title={error ?? undefined}>
          {error ? error : runningHere ? 'Your ClickUp timer runs on this task.' : runningElsewhere ? 'Your timer runs on another task; Start moves it here.' : 'Your own ClickUp timer, on this task.'}
        </p>
      </div>
      <div className="mt-3 flex justify-between text-[12.5px] text-slate-300 py-1 border-b border-edge">
        <span>Everyone, in all</span>
        <span className="font-mono tabular-nums">{hm(time.total)}</span>
      </div>
      <p className="mt-3 mb-1 text-[12px] text-slate-300 font-semibold">Yours · last 90 days</p>
      {mine.length === 0 && <p className="text-[12.5px] text-slate-500">No time of yours here yet.</p>}
      {mine.map((e) => (
        <div key={e.id} className="flex justify-between gap-3 py-1 text-[12.5px] text-slate-300">
          <span className="truncate">
            {dayText(e.start)}
            {e.note && <span className="text-slate-500"> · {e.note}</span>}
          </span>
          <span className="font-mono tabular-nums shrink-0">{hm(e.duration)}</span>
        </div>
      ))}
    </div>
  );
};

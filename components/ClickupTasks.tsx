import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CalendarDays, ExternalLink, FileText, FolderOpen, Link2, ListChecks, Loader2, RefreshCw, Search, Table2, Users, WifiOff } from 'lucide-react';
import type { BatchJob } from '../types';
import {
  clickupConnected,
  connectClickup,
  keptClickupConnected,
  keptClickupList,
  hasScript,
  isDoneStatus,
  listClickupTasks,
  openClickupExpert,
  openOutside,
  type ClickupStatus,
  type ClickupTask,
} from '../services/clickup';
import { YoutubeMark } from './LinkImport';
import { ToolWindow } from './ToolWindow';

/*
 * From ClickUp (Mock A, 2026-12-13): the team's Monthly Calendar tasks that
 * still need a dub. The first page has only a strip with a button, as Projects
 * has (2026-12-25); the people, status chips and tasks are in the window it
 * opens. Open starts the ClickUp window (Mock B) for that task, over this one,
 * so closing it comes back to the list. Not connected: a token box.
 */

const pill = 'shrink-0 inline-flex items-center h-5 px-2 rounded-full text-[10.5px] font-semibold whitespace-nowrap';

/** The video's kind, as the task says it: LAU (long), Reel, Short… */
export const kindOf = (t: ClickupTask) => t.kind.replace(/[()]/g, '').trim() || (t.video.platform === 'IG' ? 'Reel' : 'Video');

/** A status as a dot of its ClickUp colour and its name. */
export const StatusName: React.FC<{ status: string; color?: string; className?: string }> = ({ status, color, className = '' }) => (
  <span className={`inline-flex items-center gap-2 whitespace-nowrap ${className}`}>
    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: color || '#87909e' }} />
    <span className="first-letter:uppercase inline-block">{status}</span>
  </span>
);

/** How many tasks wait at each status, as one bar in ClickUp's own colours. */
export const StatusBar: React.FC<{ parts: { status: string; count: number; color: string }[]; picked?: string | null }> = ({ parts, picked }) => (
  <div className="flex gap-[3px] h-1.5" aria-hidden="true">
    {parts.map((p) => (
      <span
        key={p.status}
        className={`rounded-full min-w-1.5 transition-opacity ${picked && picked !== p.status ? 'opacity-25' : ''}`}
        style={{ flex: `${p.count} 1 0`, background: p.color }}
      />
    ))}
  </div>
);

export const ScriptMark: React.FC<{ task: ClickupTask }> = ({ task }) =>
  hasScript(task) ? (
    <span className={`${pill} align-middle bg-emerald-500/12 text-emerald-300`} title="The task has a script folder">
      <FileText className="w-3 h-3 mr-1" /> Script
    </span>
  ) : (
    <span className="text-[11.5px] text-slate-500 whitespace-nowrap">No script</span>
  );

/** The day a task is due, amber when close and red when passed. */
export const DueMark: React.FC<{ due: string }> = ({ due }) => {
  const d = dueOf(due);
  if (!d) return null;
  return (
    <span className={`inline-flex align-middle items-center gap-1.5 text-[12px] tabular-nums whitespace-nowrap ${d.tone}`} title={d.title}>
      <CalendarDays className="w-3.5 h-3.5 opacity-70" /> {d.text}
    </span>
  );
};

/** Rows still being read. */
export const TasksLoading: React.FC = () => (
  <div role="status" aria-label="Reading ClickUp" className="p-2 motion-safe:animate-pulse">
    {[62, 48, 71, 55, 66].map((w) => (
      <div key={w} className="flex items-center gap-3 px-3 py-2">
        <span className="w-9 h-9 rounded-[10px] bg-slate-800" />
        <span className="flex-1 space-y-2">
          <span className="block h-2.5 rounded-full bg-slate-800" style={{ width: `${w}%` }} />
          <span className="block h-2 rounded-full bg-slate-800/60" style={{ width: `${w * 0.6}%` }} />
        </span>
      </div>
    ))}
  </div>
);

/** No task to show: nothing found, or nothing left. */
export const TasksEmpty: React.FC<{ searching: boolean; children: React.ReactNode }> = ({ searching, children }) => (
  <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
    <span className="w-11 h-11 rounded-2xl border border-edge bg-slate-950/60 text-slate-500 flex items-center justify-center">
      {searching ? <Search className="w-5 h-5" /> : <ListChecks className="w-5 h-5" />}
    </span>
    <p className="text-[13px] text-slate-400">{children}</p>
  </div>
);

export const StatusPill: React.FC<{ status: string; color?: string }> = ({ status, color }) => (
  <span className={`${pill} border capitalize`} style={{ borderColor: `${color || '#64748b'}66`, color: color && color !== '#87909e' ? color : '#cbd5e1', background: `${color || '#64748b'}1f` }}>
    {status}
  </span>
);

/** A due day in words, and whether it has passed or is close. */
const dueOf = (iso: string) => {
  if (!iso) return null;
  const day = new Date(`${iso}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((day.getTime() - today.getTime()) / 86400000);
  const date = day.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return {
    text: days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : date,
    title: days < 0 ? `Was due ${date}` : `Due ${date}`,
    tone: days < 0 ? 'text-rose-300' : days <= 1 ? 'text-amber-300' : 'text-slate-400',
  };
};

/** Where the original video is: YouTube, Instagram, or no link yet. */
export const PlatformTile: React.FC<{ platform: string; linked: boolean; small?: boolean }> = ({ platform, linked, small = false }) => {
  const tile = `${small ? 'w-[26px] h-[26px] rounded-lg' : 'w-9 h-9 rounded-[10px]'} shrink-0 border flex items-center justify-center`;
  if (linked && platform === 'YT')
    return (
      <span className={`${tile} bg-red-500/10 border-red-500/20`} title="From YouTube">
        <YoutubeMark height={small ? 10 : 13} />
      </span>
    );
  if (linked && platform === 'IG')
    return (
      <span className={`${tile} bg-pink-500/10 border-pink-500/20 text-pink-300`} title="From Instagram">
        <svg width={small ? 13 : 17} height={small ? 13 : 17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" role="img" aria-label="Instagram">
          <rect x="3" y="3" width="18" height="18" rx="5.5" />
          <circle cx="12" cy="12" r="4.2" />
          <circle cx="17.2" cy="6.8" r="1.2" fill="currentColor" stroke="none" />
        </svg>
      </span>
    );
  return (
    <span className={`${tile} ${linked ? 'bg-slate-950/60 border-edge text-slate-400' : 'bg-amber-500/10 border-amber-500/20 text-amber-300'}`} title={linked ? 'The original video' : 'The task has no video link'}>
      <Link2 className={small ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
    </span>
  );
};

/** One person the tasks are given to, as the people row shows them. */
type Person = { name: string; initials: string; color: string; count: number };
const PERSON_KEY = 'dhvani.clickupPerson';

/** What a role field's name says the person does: "Dubbing Volunteer (Hindi)" → Dubbing. */
const roleOf = (field: string) =>
  /dub/i.test(field)
    ? 'Dubbing'
    : /proof/i.test(field)
      ? 'Proofing'
      : /edit/i.test(field)
        ? 'Editing'
        : /translat/i.test(field)
          ? 'Translation'
          : /thumb/i.test(field)
            ? 'Thumbnail'
            : field.replace(/\s*\(.*?\)\s*\d*$/, '').trim();
/** Fields that name who does a part of the task. "AI" is not a person. */
const ROLE_FIELD = /volunteer|editor|translator|maker|assign|artist|voice/i;
const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase() || '?';

/**
 * Who works on a task, and as what. The team writes names in dropdown fields
 * (Dubbing Volunteer, Proofing Volunteer, Video editor…), rarely in ClickUp's
 * own assignees, so both count.
 */
export const taskPeople = (t: ClickupTask) => {
  const out = new Map<string, { name: string; initials: string; color: string; roles: string[] }>();
  const add = (name: string, color: string, role: string, initials?: string) => {
    const key = name.trim();
    if (!key || /^(ai|none|n\/?a|-)$/i.test(key)) return;
    const p = out.get(key) ?? { name: key, initials: initials || initialsOf(key), color, roles: [] };
    if (!p.color && color) p.color = color;
    if (role && !p.roles.includes(role)) p.roles.push(role);
    out.set(key, p);
  };
  for (const a of t.assignees ?? []) add(a.name, a.color, '', a.initials);
  for (const f of t.fields ?? []) {
    if (!f.text || !ROLE_FIELD.test(f.name) || !/drop_down|users|labels|short_text/.test(f.type)) continue;
    for (const name of f.text.split(/\s*,\s*/)) add(name, f.options?.find((o) => o.name === name)?.color ?? '', roleOf(f.name));
  }
  return [...out.values()];
};

/** A person's round badge: ClickUp's own colour, or a quiet grey. */
const isLight = (hex: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return false;
  const n = parseInt(m[1], 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 160;
};
export const Avatar: React.FC<{ person: Pick<Person, 'initials' | 'color'>; title?: string; className?: string }> = ({ person, title, className = '' }) => (
  <span
    title={title}
    className={`${className} w-[22px] h-[22px] shrink-0 rounded-full inline-flex items-center justify-center text-[9.5px] font-bold ${
      isLight(person.color) ? 'text-slate-900' : 'text-white'
    }`}
    style={{ background: person.color || '#5a5d66' }}
  >
    {person.initials}
  </span>
);

/*
 * People (Mock A, 2026-12-21): everyone the to-dub tasks are given to, down
 * the window's left side. Picking a name keeps only that person's tasks, and
 * the first one gets Start. The pick is kept on this computer. The tasks are
 * grouped by status, furthest along first, in ClickUp's own status colours;
 * the bar on top shows how many wait at each. A task that already has a
 * project here offers Go to project instead, so its video is not fetched and
 * added again.
 */
export const ClickupTasks: React.FC<{
  onOpenTask: (task: ClickupTask) => void;
  projects?: BatchJob[];
  onOpenProject?: (id: string) => void;
}> = ({ onOpenTask, projects, onOpenProject }) => {
  // A list read earlier this run shows at once: no new read of ClickUp on every visit.
  const [connected, setConnected] = useState<boolean | null>(() => keptClickupConnected());
  const [tasks, setTasks] = useState<ClickupTask[] | null>(() => keptClickupList()?.tasks ?? null);
  const [statuses, setStatuses] = useState<ClickupStatus[]>(() => keptClickupList()?.statuses ?? []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  /** The picked person's name, '' for everyone. */
  const [person, setPerson] = useState(() => localStorage.getItem(PERSON_KEY) || '');
  const [query, setQuery] = useState('');
  const [token, setToken] = useState('');
  const [saving, setSaving] = useState(false);

  /** `fresh`: the refresh button, Try again, back online. Otherwise the kept list while it is fresh. */
  const load = useCallback(async (fresh = false) => {
    setLoading(true);
    try {
      const data = await listClickupTasks({ fresh });
      // The error stays up while trying again (its button says Trying…), and goes once ClickUp answers.
      setError(null);
      setTasks(data.tasks);
      setStatuses(data.statuses);
    } catch (e: any) {
      setError(e?.message || 'ClickUp could not be read.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    clickupConnected()
      .then((on) => {
        setConnected(on);
        if (on) void load();
      })
      .catch(() => setConnected(false));
  }, [load]);

  useEffect(() => {
    if (!open) return;
    // Escape is for the window on top: a task opened from here closes first.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelectorAll('[aria-modal="true"]').length > 1) return;
      setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  useEffect(() => localStorage.setItem(PERSON_KEY, person), [person]);
  // Back online after ClickUp could not be reached: read it again by itself.
  useEffect(() => {
    if (!error || !connected) return;
    const back = () => void load(true);
    window.addEventListener('online', back);
    return () => window.removeEventListener('online', back);
  }, [error, connected, load]);
  /** ClickUp could not be reached at all (no internet, or ClickUp is down), not a refusal. */
  const offline = Boolean(error && /reach|internet|network|fetch/i.test(error));

  /** Tasks still to dub, in the list's status order. */
  const todo = useMemo(() => (tasks ?? []).filter((t) => !isDoneStatus(t.status)), [tasks]);
  /** The picked person's, or everyone's. */
  const theirs = useMemo(() => (person ? todo.filter((t) => taskPeople(t).some((a) => a.name === person)) : todo), [todo, person]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of theirs) m.set(t.status, (m.get(t.status) ?? 0) + 1);
    return m;
  }, [theirs]);
  const chips = useMemo(() => {
    const ordered = statuses.map((s) => s.status).filter((s) => counts.has(s));
    for (const s of counts.keys()) if (!ordered.includes(s)) ordered.push(s);
    // Furthest along first: those are ready to dub.
    return ordered.reverse();
  }, [statuses, counts]);
  /** Everyone with a task still to dub, most tasks first; the picked one stays even with none left. */
  const people = useMemo(() => {
    const m = new Map<string, Person>();
    for (const t of todo)
      for (const a of taskPeople(t)) {
        const p = m.get(a.name);
        if (p) p.count += 1;
        else m.set(a.name, { name: a.name, initials: a.initials, color: a.color, count: 1 });
      }
    if (person && !m.has(person)) m.set(person, { name: person, initials: initialsOf(person), color: '', count: 0 });
    return [...m.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [todo, person]);
  const colourOf = (status: string) => statuses.find((s) => s.status === status)?.color || theirs.find((t) => t.status === status)?.statusColor || '#87909e';
  const picked = filter && counts.has(filter) ? filter : null;
  /** The tasks shown, grouped by status, furthest along first, each group by due date. */
  const groups = useMemo(() => {
    const words = query.trim().toLowerCase();
    const found = words ? theirs.filter((t) => [t.name, t.englishTitle, t.localTitle, t.thumbnailText, t.link].join(' ').toLowerCase().includes(words)) : theirs;
    const byDue = (a: ClickupTask, b: ClickupTask) => (a.due || '9999').localeCompare(b.due || '9999');
    return chips
      .filter((s) => !picked || s === picked)
      .map((status) => ({ status, tasks: found.filter((t) => t.status === status).sort(byDue) }))
      .filter((g) => g.tasks.length > 0);
  }, [theirs, chips, picked, query]);
  /** The people column is there only when a task shown has someone. */
  const anyPeople = useMemo(() => groups.some((g) => g.tasks.some((t) => taskPeople(t).length > 0)), [groups]);
  /** The newest project made from each task. */
  const projectByTask = useMemo(() => {
    const m = new Map<string, BatchJob>();
    for (const job of projects ?? []) {
      const id = job.clickup?.taskId;
      if (id && (!m.has(id) || (job.updatedAt ?? 0) > (m.get(id)!.updatedAt ?? 0))) m.set(id, job);
    }
    return m;
  }, [projects]);
  /** The task Start opens: the picked person's first one not yet in Dhvani. */
  const nextId = useMemo(() => {
    if (!person) return null;
    for (const g of groups) for (const t of g.tasks) if (!projectByTask.has(t.id)) return t.id;
    return null;
  }, [person, groups, projectByTask]);

  const connect = async () => {
    setSaving(true);
    setError(null);
    try {
      const r = await connectClickup(token.trim());
      setConnected(r.connected);
      setToken('');
      if (r.connected) void load(true);
    } catch (e: any) {
      setError(e?.message || 'ClickUp did not accept the token.');
    } finally {
      setSaving(false);
    }
  };

  /** One task's row: its video, title, day, script, people, and Open. */
  const taskRow = (t: ClickupTask) => {
    const project = projectByTask.get(t.id);
    const start = t.id === nextId;
    const on = taskPeople(t);
    const under = t.localTitle || t.thumbnailText;
    return (
      <li key={t.id} className="group flex items-center gap-3 mx-2 px-3 py-2 rounded-xl hover:bg-white/[0.04] transition-colors">
        <PlatformTile platform={t.video.platform} linked={Boolean(t.video.id)} />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] leading-5 font-medium text-slate-100 truncate" title={t.name}>
            {t.englishTitle || t.name}
          </span>
          <span className="block text-[12px] leading-5 text-slate-400 truncate" title={under || undefined}>
            <span className="text-slate-500">{kindOf(t)}</span>
            {under && ` · ${under}`}
          </span>
        </span>
        <span className="w-[5.5rem] shrink-0 flex items-center">
          <DueMark due={t.due} />
        </span>
        <span className="w-[4.25rem] shrink-0 flex items-center">
          <ScriptMark task={t} />
        </span>
        {anyPeople && (
          <span className="hidden md:flex w-[3.75rem] shrink-0 -space-x-1.5">
            {on.slice(0, 3).map((a) => (
              <Avatar key={a.name} person={a} title={a.roles.length ? `${a.name}: ${a.roles.join(', ')}` : a.name} className="ring-2 ring-slate-900" />
            ))}
          </span>
        )}
        <span className="w-[8.75rem] shrink-0 flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => openOutside(t.url)}
            title="Open the task in ClickUp"
            aria-label="Open the task in ClickUp"
            className="w-7 h-7 shrink-0 rounded-lg flex items-center justify-center text-slate-500 hover:text-white hover:bg-white/5 opacity-0 group-hover:opacity-100 focus:opacity-100 cursor-default"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
          {project && onOpenProject ? (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenProject(project.id);
              }}
              title="This task already has a project here: open it, without fetching the video again"
              className="h-8 px-2.5 rounded-lg border border-edge text-slate-200 hover:text-white hover:bg-white/5 text-[12px] font-medium flex items-center gap-1.5 cursor-default"
            >
              <FolderOpen className="w-3.5 h-3.5" /> Go to project
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onOpenTask(t)}
              className={`h-8 px-3.5 rounded-lg border text-[12px] font-semibold transition-colors cursor-default ${
                start
                  ? 'bg-indigo-600 border-indigo-600 hover:bg-indigo-500 text-white'
                  : 'border-edge text-slate-200 group-hover:bg-indigo-600 group-hover:border-indigo-600 group-hover:text-white focus-visible:bg-indigo-600 focus-visible:text-white'
              }`}
            >
              {start ? 'Start' : 'Open'}
            </button>
          )}
        </span>
      </li>
    );
  };

  /** A name down the left side; `count` is that person's tasks still to dub. */
  const personRow = (name: string, label: string, count: number, badge: React.ReactNode) => (
    <button
      key={name || 'everyone'}
      type="button"
      onClick={() => setPerson(name)}
      aria-pressed={person === name}
      title={`${label}: ${count} ${count === 1 ? 'task' : 'tasks'} to dub`}
      className={`w-full h-9 px-2 rounded-lg flex items-center gap-2.5 text-[12.5px] transition-colors cursor-default ${
        person === name ? 'bg-indigo-500/15 text-white font-medium' : 'text-slate-300 hover:bg-white/5'
      }`}
    >
      {badge}
      <span className="hidden md:block flex-1 min-w-0 text-left truncate">{label}</span>
      <span className="hidden md:block text-[11.5px] tabular-nums text-slate-500">{count}</span>
    </button>
  );

  if (connected === null) return null;

  const summary = !connected
    ? 'not connected'
    : error && tasks === null
      ? offline
        ? 'offline'
        : 'could not read'
      : tasks === null
        ? 'reading…'
        : person
          ? `${person} · ${theirs.length} ${theirs.length === 1 ? 'task' : 'tasks'}`
          : `${todo.length} to dub`;

  const openWindow = () => {
    setOpen(true);
    // The kept list shows at once; an old one is read again behind it.
    if (connected) void load();
  };

  const listWindow = (
    <ToolWindow
      onClose={() => setOpen(false)}
      title="From ClickUp"
      subtitle={<span className="first-letter:uppercase inline-block">{summary}</span>}
      icon={ListChecks}
      tone="indigo"
      widthClassName={connected ? 'max-w-[68rem]' : 'max-w-[34rem]'}
      heightClassName={connected ? 'h-[46rem]' : ''}
      // Under the task's own window, which opens over this one.
      layerClassName="z-[49]"
      bodyScrolls={false}
      headerExtra={
        connected ? (
          <>
            <label className="h-8 w-52 px-2.5 rounded-lg border border-edge bg-slate-950/60 focus-within:border-indigo-500/60 flex items-center gap-2 text-slate-500">
              <Search className="w-3.5 h-3.5 shrink-0" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Find a task"
                aria-label="Find a task"
                spellCheck={false}
                className="flex-1 min-w-0 bg-transparent text-[12.5px] text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openClickupExpert();
              }}
              title="Expert view: every task in a table, fields, comments and time"
              className="h-8 px-2.5 rounded-lg flex items-center gap-1.5 text-[12px] text-slate-300 hover:text-white hover:bg-white/5 cursor-default"
            >
              <Table2 className="w-4 h-4" /> Expert view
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
          </>
        ) : undefined
      }
    >
      {!connected && (
        <div className="px-5 py-4">
          <p className="text-[12.5px] text-slate-300">Paste your ClickUp token to list the Monthly Calendar's tasks here.</p>
          <p className="text-[11.5px] text-slate-500 mt-0.5">ClickUp → your avatar → Settings → Apps → API Token. It stays on this computer.</p>
          <div className="flex gap-2 mt-2.5">
            <input
              type="password"
              autoFocus
              value={token}
              onChange={(e) => setToken(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && token.trim() && void connect()}
              placeholder="pk_…"
              spellCheck={false}
              autoComplete="off"
              className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-slate-950/60 border border-edge text-[13px] font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500/60"
            />
            <button
              type="button"
              onClick={() => void connect()}
              disabled={!token.trim() || saving}
              className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-[12.5px] font-semibold flex items-center gap-1.5 cursor-default"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Connect
            </button>
          </div>
          {error && <p className="mt-2 text-[12px] text-rose-300">{error}</p>}
        </div>
      )}

      {connected && (
        <div className="flex-1 min-h-0 flex">
          {people.length > 0 && (
            <nav aria-label="People" className="shrink-0 w-14 md:w-[12.5rem] p-2.5 space-y-0.5 overflow-y-auto [scrollbar-width:thin] border-r border-edge bg-slate-950/40">
              {personRow(
                '',
                'Everyone',
                todo.length,
                <span className="w-[22px] h-[22px] shrink-0 rounded-full bg-slate-700 text-slate-300 inline-flex items-center justify-center">
                  <Users className="w-3 h-3" />
                </span>
              )}
              {people.map((p) => personRow(p.name, p.name, p.count, <Avatar person={p} />))}
            </nav>
          )}
          <div className="relative flex-1 min-w-0 flex flex-col">
            {chips.length > 0 && (
              <div className="shrink-0 px-5 pt-4 pb-3 border-b border-edge">
                <StatusBar parts={chips.map((s) => ({ status: s, count: counts.get(s) ?? 0, color: colourOf(s) }))} picked={picked} />
                <div role="group" aria-label="Status" className="mt-3 flex flex-wrap items-center gap-1">
                  {[null, ...chips].map((s) => (
                    <button
                      key={s ?? 'all'}
                      type="button"
                      onClick={() => setFilter(s === picked ? null : s)}
                      aria-pressed={picked === s}
                      className={`h-7 px-2.5 rounded-lg text-[12px] flex items-center gap-1.5 transition-colors cursor-default ${
                        picked === s ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
                      }`}
                    >
                      {s && <span className="w-2 h-2 rounded-full shrink-0" style={{ background: colourOf(s) }} />}
                      <span className="first-letter:uppercase inline-block">{s ?? 'All'}</span>
                      <span className="tabular-nums text-[11.5px] text-slate-500">{s ? counts.get(s) : theirs.length}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {/* With the kept list showing it lies over the list's foot: read again behind it, a failure pushed the tasks down */}
            {error && (
              <div role="alert" className={`${groups.length > 0 ? 'absolute z-[2] inset-x-5 bottom-3 bg-[#25211a] shadow-xl shadow-black/50' : 'shrink-0 mx-5 my-3 bg-amber-400/[0.05]'} flex items-center gap-3 rounded-xl border border-amber-400/20 px-3 py-2.5`}>
                <span className="w-8 h-8 shrink-0 rounded-lg bg-amber-400/10 text-amber-300 flex items-center justify-center">
                  {offline ? <WifiOff className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold text-slate-100">{offline ? "Can't reach ClickUp" : 'ClickUp could not be read'}</span>
                  <span className="block text-[12px] text-slate-400 truncate" title={error}>
                    {offline ? 'Check the internet connection. The tasks come back here by themselves once it is on.' : error}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => void load(true)}
                  disabled={loading}
                  className="shrink-0 h-8 px-3 rounded-lg border border-edge bg-white/[0.03] text-[12px] font-medium text-slate-200 hover:text-white hover:bg-white/[0.07] disabled:opacity-50 flex items-center gap-1.5 cursor-default"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  {loading ? 'Trying…' : 'Try again'}
                </button>
              </div>
            )}
            {tasks === null && !error && <TasksLoading />}
            {tasks !== null && groups.length === 0 && !error && (
              <TasksEmpty searching={Boolean(query.trim())}>
                {query.trim() ? `No task matches "${query.trim()}".` : person ? `Nothing left for ${person} to dub.` : 'Nothing left to dub.'}
              </TasksEmpty>
            )}
            {groups.length > 0 && (
              // Another person or status starts from the top of its list.
              <div key={`${person}|${picked ?? ''}`} className={`flex-1 min-h-0 overflow-y-auto overscroll-contain [scrollbar-width:thin] ${error ? 'pb-20' : 'pb-3'}`}>
                {groups.map((g) => (
                  <section key={g.status} aria-label={g.status}>
                    <h3 className="sticky top-0 z-[1] px-5 pt-3 pb-1.5 bg-slate-900 flex items-center gap-2 text-[12px] font-semibold text-slate-300">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ background: colourOf(g.status) }} />
                      <span className="first-letter:uppercase inline-block">{g.status}</span>
                      <span className="font-normal tabular-nums text-slate-500">{g.tasks.length}</span>
                    </h3>
                    <ul>{g.tasks.map(taskRow)}</ul>
                  </section>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </ToolWindow>
  );

  return (
    <section aria-label="From ClickUp" className="flex items-center gap-3.5 min-w-0 px-3.5 py-3 rounded-2xl border border-edge bg-slate-900">
      <span className="w-10 h-10 shrink-0 rounded-xl bg-slate-950/60 border border-edge text-slate-400 flex items-center justify-center">
        <ListChecks className="w-[18px] h-[18px]" />
      </span>
      <span className="flex-1 min-w-0 truncate">
        <span className="text-[14px] font-semibold text-slate-100">ClickUp</span>
        <span className="text-[12.5px] text-slate-400"> · {summary}</span>
      </span>
      <button
        type="button"
        onClick={openWindow}
        aria-haspopup="dialog"
        className="shrink-0 h-9 px-3.5 rounded-lg border border-edge bg-slate-950/70 hover:bg-slate-800 text-[13px] font-medium text-slate-200 hover:text-white transition-colors cursor-default"
      >
        {connected ? 'All tasks' : 'Connect'}
      </button>
      {/* Inside #root, a layer of its own: on the body it would cover the task's window, which App draws there. */}
      {open && createPortal(listWindow, document.getElementById('root') ?? document.body)}
    </section>
  );
};

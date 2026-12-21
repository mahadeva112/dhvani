import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ExternalLink, FileText, FolderOpen, Link2, ListChecks, Loader2, RefreshCw, Table2, Users, WifiOff } from 'lucide-react';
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

/*
 * From ClickUp (Mock A, 2026-12-13): under the drop area, the team's Monthly
 * Calendar tasks that still need a dub. Status chips filter; Open starts the
 * ClickUp window (Mock B) for that task. Not connected: a token box.
 */

const pill = 'shrink-0 inline-flex items-center h-5 px-2 rounded-full text-[10.5px] font-semibold whitespace-nowrap';

/** The video's kind, as the task says it: LAU (long), Reel, Short… */
export const KindPill: React.FC<{ kind: string; platform: string }> = ({ kind, platform }) => {
  const reel = /reel/i.test(kind) || platform === 'IG';
  return <span className={`${pill} ${reel ? 'bg-pink-500/15 text-pink-300' : 'bg-violet-500/15 text-violet-300'}`}>{kind || (reel ? 'Reel' : 'Video')}</span>;
};

export const StatusPill: React.FC<{ status: string; color?: string }> = ({ status, color }) => (
  <span className={`${pill} border capitalize`} style={{ borderColor: `${color || '#64748b'}66`, color: color && color !== '#87909e' ? color : '#cbd5e1', background: `${color || '#64748b'}1f` }}>
    {status}
  </span>
);

const dueLabel = (iso: string) => {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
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
const Avatar: React.FC<{ person: Pick<Person, 'initials' | 'color'> }> = ({ person }) => (
  <span
    className={`w-[22px] h-[22px] shrink-0 rounded-full inline-flex items-center justify-center text-[9.5px] font-bold ${
      isLight(person.color) ? 'text-slate-900' : 'text-white'
    }`}
    style={{ background: person.color || '#5a5d66' }}
  >
    {person.initials}
  </span>
);

/*
 * People (Mock A, 2026-12-21): a row of everyone the to-dub tasks are given
 * to. Picking a name shows all of that person's tasks, grouped by status with
 * the furthest along first; the first one gets Start. The pick is kept on this
 * computer. A task that already has a project here offers Go to project
 * instead, so its video is not fetched and added again.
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
  const [open, setOpen] = useState(() => localStorage.getItem('dhvani.clickupOpen') !== '0');
  /** The picked person's name, '' for everyone. */
  const [person, setPerson] = useState(() => localStorage.getItem(PERSON_KEY) || '');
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

  useEffect(() => localStorage.setItem('dhvani.clickupOpen', open ? '1' : '0'), [open]);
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
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of todo) m.set(t.status, (m.get(t.status) ?? 0) + 1);
    return m;
  }, [todo]);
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
  /** The picked person's tasks, grouped by status, furthest along first, each group by due date. */
  const mine = useMemo(() => {
    if (!person) return [];
    const theirs = todo.filter((t) => taskPeople(t).some((a) => a.name === person));
    const byDue = (a: ClickupTask, b: ClickupTask) => (a.due || '9999').localeCompare(b.due || '9999');
    return chips.map((status) => ({ status, tasks: theirs.filter((t) => t.status === status).sort(byDue) })).filter((g) => g.tasks.length > 0);
  }, [todo, person, chips]);
  const mineCount = mine.reduce((n, g) => n + g.tasks.length, 0);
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
    for (const g of mine) for (const t of g.tasks) if (!projectByTask.has(t.id)) return t.id;
    return null;
  }, [mine, projectByTask]);

  const picked = filter && counts.has(filter) ? filter : chips[0] ?? null;
  const shown = useMemo(
    () => todo.filter((t) => !picked || t.status === picked).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999')),
    [todo, picked]
  );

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

  /** One task's row. `start`: the picked person's next task, with Start. */
  const taskRow = (t: ClickupTask, start = false) => {
    const project = projectByTask.get(t.id);
    const roles = person ? taskPeople(t).find((a) => a.name === person)?.roles ?? [] : [];
    return (
      <li key={t.id} className="group flex items-center gap-3 px-3.5 py-2 hover:bg-white/[0.03]">
        <KindPill kind={t.kind} platform={t.video.platform} />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] text-slate-100 truncate" title={t.name}>
            {t.englishTitle || t.name}
          </span>
          <span className="block text-[11.5px] text-slate-500 truncate">
            {t.localTitle || t.thumbnailText || (t.link ? t.link.replace(/^https?:\/\/(www\.)?/, '') : 'No video link')}
            {t.due && ` · due ${dueLabel(t.due)}`}
            {project && <span className="text-violet-300"> · In Dhvani</span>}
          </span>
        </span>
        {roles.map((r) => (
          <span key={r} className={`${pill} bg-sky-500/12 text-sky-300`} title={`${person}'s part in this task`}>
            {r}
          </span>
        ))}
        {hasScript(t) ? (
          <span className={`${pill} bg-emerald-500/12 text-emerald-300`} title="The task has a script folder">
            <FileText className="w-3 h-3 mr-1" /> Script
          </span>
        ) : (
          <span className={`${pill} border border-edge text-slate-500`}>No script</span>
        )}
        {!t.video.id && (
          <span className={`${pill} bg-amber-500/12 text-amber-300`} title="The task has no video link">
            <Link2 className="w-3 h-3 mr-1" /> No link
          </span>
        )}
        <button
          type="button"
          onClick={() => openOutside(t.url)}
          title="Open the task in ClickUp"
          aria-label="Open the task in ClickUp"
          className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-500 hover:text-white hover:bg-white/5 opacity-0 group-hover:opacity-100 focus:opacity-100 cursor-default"
        >
          <ExternalLink className="w-3.5 h-3.5" />
        </button>
        {project && onOpenProject ? (
          <button
            type="button"
            onClick={() => onOpenProject(project.id)}
            title="This task already has a project here: open it, without fetching the video again"
            className="h-7 px-3 rounded-lg border border-edge text-slate-200 hover:text-white hover:bg-white/5 text-[12px] font-medium flex items-center gap-1.5 cursor-default"
          >
            <FolderOpen className="w-3.5 h-3.5" /> Go to project
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onOpenTask(t)}
            className={`h-7 px-3 rounded-lg text-[12px] font-semibold cursor-default ${
              start || !person ? 'bg-violet-600 hover:bg-violet-500 text-white' : 'border border-edge text-slate-200 hover:text-white hover:bg-white/5'
            }`}
          >
            {start ? 'Start' : 'Open'}
          </button>
        )}
      </li>
    );
  };

  if (connected === null) return null;

  return (
    <section aria-label="From ClickUp" className="rounded-2xl border border-edge bg-slate-900 min-w-0 overflow-hidden">
      <div className="flex items-center gap-3 px-3.5 py-3">
        <span className="w-10 h-10 shrink-0 rounded-xl bg-violet-500/10 border border-violet-500/25 text-violet-300 flex items-center justify-center">
          <ListChecks className="w-[18px] h-[18px]" />
        </span>
        <button type="button" onClick={() => setOpen((o) => !o)} className="min-w-0 flex-1 text-left cursor-default" aria-expanded={open}>
          <span className="text-[14px] font-semibold text-slate-100">From ClickUp</span>
          <span className="text-[12.5px] text-slate-400">
            {' '}
            · {!connected
              ? 'not connected'
              : error && tasks === null
                ? offline
                  ? 'offline'
                  : 'could not read'
                : tasks === null
                  ? 'reading…'
                  : person
                    ? `${person} · ${mineCount} ${mineCount === 1 ? 'task' : 'tasks'}`
                    : `${todo.length} to dub`}
          </span>
        </button>
        {connected && (
          <button
            type="button"
            onClick={openClickupExpert}
            title="Expert view: every task in a table, fields, comments and time"
            className="h-8 px-2.5 rounded-lg flex items-center gap-1.5 text-[12px] text-slate-300 hover:text-white hover:bg-white/5 cursor-default"
          >
            <Table2 className="w-4 h-4" /> Expert view
          </button>
        )}
        {connected && (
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
        )}
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-label={open ? 'Hide' : 'Show'}
          className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5 cursor-default"
        >
          <ChevronDown className={`w-4 h-4 transition-transform ${open ? '' : '-rotate-90'}`} />
        </button>
      </div>

      {open && !connected && (
        <div className="px-3.5 pb-3.5 border-t border-edge pt-3">
          <p className="text-[12.5px] text-slate-300">Paste your ClickUp token to list the Monthly Calendar's tasks here.</p>
          <p className="text-[11.5px] text-slate-500 mt-0.5">ClickUp → your avatar → Settings → Apps → API Token. It stays on this computer.</p>
          <div className="flex gap-2 mt-2.5">
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && token.trim() && void connect()}
              placeholder="pk_…"
              spellCheck={false}
              autoComplete="off"
              className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-slate-950/60 border border-edge text-[13px] font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-violet-500/60"
            />
            <button
              type="button"
              onClick={() => void connect()}
              disabled={!token.trim() || saving}
              className="h-9 px-4 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-[12.5px] font-semibold flex items-center gap-1.5 cursor-default"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Connect
            </button>
          </div>
          {error && <p className="mt-2 text-[12px] text-rose-300">{error}</p>}
        </div>
      )}

      {open && connected && (
        <div className="border-t border-edge">
          {people.length > 0 && (
            <div role="group" aria-label="People" className="flex items-center gap-1.5 px-3.5 py-2.5 overflow-x-auto border-b border-edge/70">
              <button
                type="button"
                onClick={() => setPerson('')}
                aria-pressed={!person}
                className={`shrink-0 h-8 pl-1 pr-2.5 rounded-full border text-[12px] flex items-center gap-1.5 cursor-default transition-colors ${
                  !person ? 'border-violet-500/60 bg-violet-500/15 text-white' : 'border-edge text-slate-300 hover:bg-white/5'
                }`}
              >
                <span className="w-[22px] h-[22px] shrink-0 rounded-full bg-slate-700 text-slate-300 inline-flex items-center justify-center">
                  <Users className="w-3 h-3" />
                </span>
                Everyone <span className="tabular-nums text-[11px] opacity-60">{todo.length}</span>
              </button>
              {people.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => setPerson(p.name)}
                  aria-pressed={person === p.name}
                  title={`${p.name}: ${p.count} ${p.count === 1 ? 'task' : 'tasks'} to dub`}
                  className={`shrink-0 h-8 pl-1 pr-2.5 rounded-full border text-[12px] flex items-center gap-1.5 cursor-default transition-colors ${
                    person === p.name ? 'border-violet-500/60 bg-violet-500/15 text-white' : 'border-edge text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <Avatar person={p} />
                  {p.name} <span className="tabular-nums text-[11px] opacity-60">{p.count}</span>
                </button>
              ))}
            </div>
          )}
          {!person && chips.length > 0 && (
            <div className="flex items-center gap-1.5 px-3.5 py-2.5 overflow-x-auto">
              {chips.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setFilter(s)}
                  className={`shrink-0 h-7 px-2.5 rounded-full text-[11.5px] capitalize border cursor-default transition-colors ${
                    picked === s ? 'border-violet-500/60 bg-violet-500/15 text-violet-100' : 'border-edge text-slate-400 hover:text-slate-200 hover:bg-white/5'
                  }`}
                >
                  {s} <span className="tabular-nums opacity-70">{counts.get(s)}</span>
                </button>
              ))}
            </div>
          )}
          {error && (
            <div role="alert" className="m-3 flex items-center gap-3 rounded-xl border border-amber-400/20 bg-amber-400/[0.05] px-3 py-2.5">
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
          {tasks === null && !error && (
            <p className="px-3.5 pb-3 text-[12.5px] text-slate-500 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading ClickUp…
            </p>
          )}
          {!person && tasks !== null && shown.length === 0 && !error && <p className="px-3.5 pb-3 text-[12.5px] text-slate-500">Nothing left to dub here.</p>}
          {person && tasks !== null && mineCount === 0 && !error && <p className="px-3.5 py-3 text-[12.5px] text-slate-500">Nothing left for {person} to dub.</p>}
          {!person && shown.length > 0 && (
            <ul className="max-h-[17rem] overflow-y-auto divide-y divide-edge/70 border-t border-edge/70">{shown.map((t) => taskRow(t))}</ul>
          )}
          {person && mineCount > 0 && (
            <div className="max-h-[22rem] overflow-y-auto">
              {mine.map((g) => (
                <div key={g.status}>
                  <p className="sticky top-0 z-[1] px-3.5 py-1.5 bg-slate-950 border-b border-edge/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <span className="capitalize">{g.status}</span> · <span className="tabular-nums">{g.tasks.length}</span>
                  </p>
                  <ul className="divide-y divide-edge/70 border-b border-edge/70">{g.tasks.map((t) => taskRow(t, t.id === nextId))}</ul>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};

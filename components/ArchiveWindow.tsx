import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Archive, Captions, Check, CircleDashed, FileText, Film, FolderOpen, Loader2, Mic, Package, TriangleAlert } from 'lucide-react';
import { ToolWindow, toolPrimaryButton, toolSecondaryButton } from './ToolWindow';
import { Select, type SelectOption } from './Select';
import { DatePicker } from './DatePicker';
import type { BatchJob } from '../types';
import {
  ARCHIVE_CHANGED_EVENT,
  archiveDefaults,
  lookupVideo,
  newArchive,
  pickFolder,
  planArchive,
  readArchiveStatus,
  revealInArchive,
  updateArchive,
  voiceCount,
  withCategory,
  type ArchiveFile,
  type ArchiveStatus,
  type ProjectArchive,
} from '../services/archive';
import { APP_LANGUAGE_CODES, CATEGORIES, categoryById, channels, cleanTitle, departments, extractVideoId, languages } from '../server/lib/archiveNamer.js';

/*
 * Archive (Mock A, 2026-12-12): the project's ILP archive name built from a
 * few fields with the Namer's rules, shown in its labelled pieces; the folder
 * it goes in; and what is already in it, with a button for each file still
 * missing. The switch at the top sends every export there (Mock C's "Save to"
 * line says so in each export window).
 */

export const OPEN_ARCHIVE_EVENT = 'dhvani:open-archive';
export const openArchive = () => window.dispatchEvent(new Event(OPEN_ARCHIVE_EVENT));

/** What the checklist's buttons do: each saves one file the way its export does, or null when there is nothing to save yet. */
export interface ArchiveActions {
  voice: (n: number) => (() => void) | null;
  /** The speaker voice n belongs to, when the dub has several. */
  voiceName: (n: number) => string | null;
  subtitles: (() => void) | null;
  script: (() => void) | null;
  project: (() => void) | null;
}

const input =
  'h-9 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-2.5 text-[13px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500';

const Switch: React.FC<{ label: string; on: boolean; onChange: (on: boolean) => void; disabled?: boolean }> = ({ label, on, onChange, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!on)}
    className={`relative w-[34px] h-5 rounded-full shrink-0 transition-colors cursor-default disabled:opacity-50 ${on ? 'bg-indigo-500' : 'bg-slate-700'}`}
  >
    <span className={`absolute top-[3px] w-3.5 h-3.5 rounded-full bg-white transition-all ${on ? 'left-[17px]' : 'left-[3px]'}`} />
  </button>
);

const CATEGORY_OPTIONS: SelectOption[] = CATEGORIES.filter((c) => c.files).map((c) => ({ value: c.id, label: `${c.ref} ${c.label}` }));
// Only the languages Dhvani dubs into, and English; the archive's other 29 never come up here.
const languageOption = (l: { code: string; name: string }): SelectOption => ({ value: l.code, label: l.name.replace(/\s*\(.*\)$/, ''), hint: l.code });
const LANGUAGE_OPTIONS: SelectOption[] = APP_LANGUAGE_CODES.map((code) => languages.find((l) => l.code === code))
  .filter(Boolean)
  .map((l) => languageOption(l!));
/** The list, plus a project's own code when an older archive set one outside it, so it still shows. */
const languageOptions = (value: string): SelectOption[] => {
  if (!value || LANGUAGE_OPTIONS.some((o) => o.value === value)) return LANGUAGE_OPTIONS;
  const old = languages.find((l) => l.code === value);
  return old ? [...LANGUAGE_OPTIONS, languageOption(old)] : LANGUAGE_OPTIONS;
};
const DEPARTMENT_OPTIONS: SelectOption[] = departments.map((d: { code: string; name?: string }) => ({ value: d.code, label: d.name ? `${d.code} · ${d.name}` : d.code }));
const channelOptions = (platforms?: string[]): SelectOption[] =>
  channels.filter((c) => !platforms || platforms.includes(c.platform)).map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` }));

type Field = { key: string; label: string; type: string; required?: boolean; placeholder?: string; platforms?: string[]; options?: { value: string; label: string }[]; showIf?: Record<string, string> };

const when = (ms: number | null) => (ms ? new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

export const ArchiveWindow: React.FC<{ job: BatchJob | null; onClose: () => void; actions: ArchiveActions }> = ({ job, onClose, actions }) => {
  const archive: ProjectArchive = job?.archive ?? newArchive(job);
  const voices = voiceCount(job);
  const plan = useMemo(() => planArchive(archive, voices), [archive, voices]);
  const cat = categoryById(archive.category);
  const [status, setStatus] = useState<ArchiveStatus | null>(null);
  const [looking, setLooking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = useCallback((next: ProjectArchive) => updateArchive(next), []);
  const setField = (key: string, value: string) => change({ ...archive, fields: { ...archive.fields, [key]: value } });

  // A first open: the folder the Namer used last, when this computer has none of its own.
  useEffect(() => {
    if (archive.root) return;
    archiveDefaults()
      .then(({ root }) => root && change({ ...archive, root }))
      .catch(() => {});
    // Once per open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refresh = useCallback(() => {
    if (!plan.target || plan.files.length === 0) {
      setStatus(null);
      return;
    }
    readArchiveStatus(plan.target, plan.files)
      .then(setStatus)
      .catch(() => setStatus(null));
  }, [plan.target, plan.files]);
  useEffect(() => {
    refresh();
    window.addEventListener(ARCHIVE_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(ARCHIVE_CHANGED_EVENT, refresh);
  }, [refresh]);

  /** A link pasted: its code now, the YouTube title from the server when the title is still empty. */
  const setLink = (link: string) => {
    const found = extractVideoId(link);
    const fields = { ...archive.fields, video_id: found.id };
    change({ ...archive, link, fields });
  };
  const fetchTitle = async () => {
    const link = archive.link || archive.fields.video_id;
    if (!link || archive.fields.title) return;
    setLooking(true);
    try {
      const found = await lookupVideo(link);
      if (found.title) change({ ...archive, fields: { ...archive.fields, video_id: found.id || archive.fields.video_id, title: found.title } });
    } catch {
      /* typed instead */
    } finally {
      setLooking(false);
    }
  };

  const browse = async () => {
    if (!pickFolder) return;
    const picked = await pickFolder(archive.root || undefined).catch(() => null);
    if (picked) change({ ...archive, root: picked });
  };

  const actionFor = (f: ArchiveFile): (() => void) | null => {
    if (f.role.startsWith('voice')) return actions.voice(Number(f.role.slice(5)));
    if (f.role === 'subtitles') return actions.subtitles;
    if (f.role === 'script') return actions.script;
    if (f.role === 'project') return actions.project;
    return null;
  };
  const missing = plan.files.filter((f, i) => !status?.files[i]?.exists && actionFor(f));
  const saveMissing = async () => {
    setError(null);
    for (const f of missing) {
      try {
        actionFor(f)?.();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
      // One at a time, so each finds the folder the last one made.
      await new Promise((r) => setTimeout(r, 400));
    }
  };

  const fields = ((cat?.fields ?? []) as Field[]).filter((f) => !f.showIf || Object.entries(f.showIf).every(([k, v]) => archive.fields[k] === v));
  const done = plan.files.filter((_, i) => status?.files[i]?.exists).length;

  const renderField = (f: Field) => {
    const value = archive.fields[f.key] ?? '';
    switch (f.type) {
      case 'channel':
        return <Select value={value} onChange={(v) => setField(f.key, v)} options={channelOptions(f.platforms)} ariaLabel={f.label} className="w-full" />;
      case 'lang':
        return <Select value={value} onChange={(v) => setField(f.key, v)} options={languageOptions(value)} ariaLabel={f.label} placeholder="Pick the language" className="w-full" />;
      case 'department':
        return <Select value={value} onChange={(v) => setField(f.key, v)} options={DEPARTMENT_OPTIONS} ariaLabel={f.label} placeholder="Pick the department" className="w-full" />;
      case 'select':
        return <Select value={value} onChange={(v) => setField(f.key, v)} options={f.options ?? []} ariaLabel={f.label} segmented />;
      case 'video_url':
        return (
          <input
            className={input}
            value={archive.link ?? value}
            onChange={(e) => setLink(e.target.value)}
            onBlur={fetchTitle}
            onPaste={() => setTimeout(fetchTitle, 0)}
            placeholder="https://youtu.be/xVbcVQApKig"
            spellCheck={false}
          />
        );
      case 'date':
        return <DatePicker value={value} onChange={(v) => setField(f.key, v)} ariaLabel={f.label} />;
      case 'month':
        return <DatePicker mode="month" value={value} onChange={(v) => setField(f.key, v)} ariaLabel={f.label} />;
      default:
        return (
          <div className="relative">
            <input
              className={input}
              value={value}
              onChange={(e) => setField(f.key, e.target.value)}
              onBlur={(e) => f.key === 'title' && e.target.value !== cleanTitle(e.target.value) && setField(f.key, cleanTitle(e.target.value))}
              placeholder={f.placeholder ?? (f.key === 'title' ? 'A Lesson From Guru Nanak' : '')}
            />
            {f.key === 'title' && looking && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-500 absolute right-2.5 top-2.5" aria-label="Fetching the title" />}
          </div>
        );
    }
  };

  /** Each piece of the name in its own colour, so a swapped field shows at a glance. */
  const pieceTone = (field: string | null, flag: string | null) =>
    flag === 'error'
      ? 'border-rose-500/60 bg-rose-500/10 text-rose-100'
      : flag === 'warning'
        ? 'border-amber-500/60 bg-amber-500/10 text-amber-100'
        : field === 'channel' || field === 'lang' || field === 'department'
          ? 'border-indigo-400/30 bg-indigo-500/10 text-indigo-100'
          : field === 'video_id' || field === 'video_made_date' || field === 'exclusive_code'
            ? 'border-sky-400/30 bg-sky-500/10 text-sky-100'
            : field === 'date' || field === 'month'
              ? 'border-amber-400/30 bg-amber-500/10 text-amber-100'
              : 'border-emerald-400/30 bg-emerald-500/10 text-emerald-100';
  const fileIcon = (role: string) => (role.startsWith('voice') ? Mic : role === 'script' ? FileText : role === 'subtitles' ? Captions : role === 'output' ? Film : Package);
  const section = 'rounded-xl border border-slate-800 bg-slate-950/40 p-3.5';
  const heading = 'text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-2.5';
  const errors = plan.issues.filter((i) => i.level === 'error').length;
  const share = plan.files.length ? done / plan.files.length : 0;

  return (
    <ToolWindow
      onClose={onClose}
      title="Archive"
      subtitle={cat ? `${cat.ref} ${cat.label}` : 'Name the archive folder'}
      icon={Archive}
      tone="emerald"
      widthClassName="max-w-[60rem]"
      // Over the Export window, which opens it from its Save to row.
      layerClassName="z-[70]"
      footer={
        <div className="flex items-center gap-2 w-full">
          {plan.target && status?.exists && (
            <button type="button" className={toolSecondaryButton} onClick={() => revealInArchive(plan.target!).catch((err) => setError(err.message))}>
              <FolderOpen className="w-4 h-4" />
              Open folder
            </button>
          )}
          {error && <span className="text-[12px] text-rose-300 truncate">{error}</span>}
          <span className="flex-1" />
          {plan.active && missing.length > 0 && (
            <button type="button" className={toolPrimaryButton} onClick={saveMissing}>
              Save the {missing.length} missing
            </button>
          )}
          <button type="button" className={toolSecondaryButton} onClick={onClose}>
            Done
          </button>
        </div>
      }
    >
      <div className="px-5 py-4 space-y-4">
        {/* Where exports go */}
        <div
          className={`flex items-center gap-3 px-4 py-3 rounded-xl border transition-colors ${
            archive.on ? (plan.active ? 'border-emerald-500/30 bg-emerald-500/[0.07]' : 'border-amber-500/30 bg-amber-500/[0.06]') : 'border-slate-800 bg-slate-950/40'
          }`}
        >
          <Switch label="Save exports to the archive" on={archive.on} onChange={(on) => change({ ...archive, on })} />
          <span className="min-w-0 flex-1">
            <span className="block text-[13.5px] font-semibold text-slate-100">{archive.on ? (plan.active ? 'Exports go to the archive' : 'Almost ready') : 'Save exports to the archive'}</span>
            <span className="block text-[12px] text-slate-400">
              {archive.on
                ? plan.active
                  ? 'Voices, script, subtitles, MP4 and the project land in the folder, named for Archives. Nothing is written over.'
                  : 'Finish the name and the folder: until then exports ask where to save.'
                : 'Off: every export asks where to save, as always.'}
            </span>
          </span>
          {plan.active && status && (
            <span className="hidden sm:inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[12px] font-medium tabular-nums">
              <Check className="w-3.5 h-3.5" />
              {done} of {plan.files.length} saved
            </span>
          )}
        </div>

        <div className="grid md:grid-cols-[minmax(0,21rem)_minmax(0,1fr)] gap-4 items-start">
          {/* Left: the fields */}
          <div className="space-y-4">
            <div className={section}>
              <p className={heading}>What it is</p>
              <div className="space-y-2.5">
                <div>
                  <p className="text-[11.5px] text-slate-400 mb-1">Category</p>
                  <Select value={archive.category} onChange={(v) => change(withCategory(archive, v))} options={CATEGORY_OPTIONS} ariaLabel="Category" className="w-full" menuWidth={380} />
                </div>
                {fields
                  .filter((f) => f.type !== 'video_url' && f.key !== 'title' && f.type !== 'date' && f.type !== 'month')
                  .map((f) => (
                    <div key={f.key}>
                      <p className="text-[11.5px] text-slate-400 mb-1">{f.label}</p>
                      {renderField(f)}
                    </div>
                  ))}
              </div>
            </div>
            <div className={section}>
              <p className={heading}>The video</p>
              <div className="space-y-2.5">
                {fields
                  .filter((f) => f.type === 'video_url' || f.key === 'title' || f.type === 'date' || f.type === 'month')
                  .map((f) => (
                    <div key={f.key}>
                      <p className="text-[11.5px] text-slate-400 mb-1">{f.label}</p>
                      {renderField(f)}
                    </div>
                  ))}
              </div>
            </div>
          </div>

          {/* Right: the name, where it goes, what is in it */}
          <div className="space-y-4 min-w-0">
            <div className={section}>
              <div className="flex items-center gap-2 mb-3">
                <p className={`${heading} !mb-0`}>Folder name</p>
                <span className="flex-1" />
                {plan.folder &&
                  (errors > 0 ? (
                    <span className="inline-flex items-center gap-1 text-[11.5px] text-rose-300">
                      <TriangleAlert className="w-3.5 h-3.5" /> Breaks {errors === 1 ? 'a rule' : `${errors} rules`}
                    </span>
                  ) : plan.issues.length > 0 ? (
                    <span className="inline-flex items-center gap-1 text-[11.5px] text-amber-300">
                      <TriangleAlert className="w-3.5 h-3.5" /> Check it
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-emerald-500/15 text-[11.5px] text-emerald-300">
                      <Check className="w-3.5 h-3.5" /> Passes every rule
                    </span>
                  ))}
              </div>
              {plan.folder ? (
                <div className="flex flex-wrap items-stretch gap-1">
                  {plan.segments.map((s, i) =>
                    s.kind === 'sep' ? (
                      <span key={i} className="self-start pt-1.5 font-mono text-[14px] text-slate-600">
                        {s.text}
                      </span>
                    ) : (
                      <span key={i} className={`inline-flex flex-col px-2.5 py-1.5 rounded-lg border ${pieceTone(s.field, s.flag)}`}>
                        <span className="font-mono text-[13px] leading-tight break-all">{s.text}</span>
                        <span className="mt-0.5 text-[10.5px] opacity-60">{s.label}</span>
                      </span>
                    )
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2 px-3 py-3 rounded-lg border border-dashed border-slate-700 text-[12.5px] text-slate-500">
                  <CircleDashed className="w-4 h-4 shrink-0" />
                  {plan.error ?? 'Fill the fields to see the name.'}
                </div>
              )}
              {plan.issues.length > 0 && (
                <div className="mt-2.5 space-y-1">
                  {plan.issues.map((i) => (
                    <p key={i.rule} className={`flex items-start gap-1.5 text-[11.5px] ${i.level === 'error' ? 'text-rose-300' : 'text-amber-300'}`}>
                      <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-px" />
                      {i.message}
                    </p>
                  ))}
                </div>
              )}

              <div className="mt-3.5 pt-3 border-t border-slate-800">
                <p className="text-[11.5px] text-slate-400 mb-1">Goes in</p>
                <div className="flex gap-2">
                  <div className="relative flex-1 min-w-0">
                    <FolderOpen className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-[11px]" aria-hidden="true" />
                    <input className={`${input} pl-8 font-mono text-[12px]`} value={archive.root} onChange={(e) => change({ ...archive, root: e.target.value })} placeholder="E:\ILP_Archive" spellCheck={false} />
                  </div>
                  {pickFolder && (
                    <button type="button" className={toolSecondaryButton} onClick={browse}>
                      Browse…
                    </button>
                  )}
                </div>
                {plan.nas && (
                  <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                    <span className="px-1.5 py-px rounded bg-slate-800 text-slate-400">NAS</span>
                    {plan.nas.path} · {plan.nas.label}
                  </p>
                )}
                {status?.before?.length && !plan.files.length ? (
                  <p className="mt-1.5 flex items-start gap-1.5 text-[11.5px] text-amber-300">
                    <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-px" />
                    Archived before from this computer: {status.before[status.before.length - 1].target} ({status.before[status.before.length - 1].at?.slice(0, 10)})
                  </p>
                ) : null}
              </div>
            </div>

            {plan.files.length > 0 && (
              <div className={`${section} !p-0 overflow-hidden`}>
                <div className="px-3.5 pt-3 pb-2.5">
                  <div className="flex items-center gap-2">
                    <p className={`${heading} !mb-0`}>In the folder</p>
                    {/* On the heading's row: known a moment later, a line of its own over the files pushed them down */}
                    <span className="flex-1 min-w-0 flex">
                      {status?.before?.length ? (
                        <span
                          className="min-w-0 flex items-center gap-1.5 text-[11.5px] text-amber-300"
                          title={`Archived before from this computer: ${status.before[status.before.length - 1].target} (${status.before[status.before.length - 1].at?.slice(0, 10)})`}
                        >
                          <TriangleAlert className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">Archived before from this computer: {status.before[status.before.length - 1].target} ({status.before[status.before.length - 1].at?.slice(0, 10)})</span>
                        </span>
                      ) : null}
                    </span>
                    {status && <span className="shrink-0 text-[11.5px] text-slate-400 tabular-nums">{done} of {plan.files.length}</span>}
                  </div>
                  <div className="mt-2 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-500" style={{ width: `${Math.round(share * 100)}%` }} />
                  </div>
                </div>
                <div className="divide-y divide-slate-800/80 border-t border-slate-800">
                  {plan.files.map((f, i) => {
                    const have = status?.files[i];
                    const act = actionFor(f);
                    const speaker = f.role.startsWith('voice') ? actions.voiceName(Number(f.role.slice(5))) : null;
                    const Icon = fileIcon(f.role);
                    return (
                      <div key={f.role} className="flex items-center gap-3 px-3.5 py-2.5">
                        <span
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                            have?.exists ? 'bg-emerald-500/15 text-emerald-300' : f.mandatory ? 'bg-rose-500/10 text-rose-300' : 'bg-slate-800/80 text-slate-500'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[12.5px] text-slate-100">
                            {f.label}
                            {speaker && <span className="text-slate-400"> · {speaker}</span>}
                            <span className="text-slate-500 text-[11.5px]"> · {f.folder}</span>
                          </span>
                          <span className="block font-mono text-[11px] text-slate-500 truncate" title={f.name}>
                            {f.name}
                          </span>
                        </span>
                        {have?.exists ? (
                          <span className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-emerald-500/10 text-[11px] text-emerald-300 whitespace-nowrap">
                            <Check className="w-3 h-3" /> {when(have.modified)}
                          </span>
                        ) : f.role === 'output' ? (
                          <span className={`h-6 px-2 inline-flex items-center rounded-full text-[11px] whitespace-nowrap ${f.mandatory ? 'bg-rose-500/10 text-rose-300' : 'text-slate-500'}`} title="Export MP4 in Video edit">
                            Must have · from Video edit
                          </span>
                        ) : act && plan.active ? (
                          <button type="button" onClick={act} className="h-7 px-3 rounded-lg border border-slate-700 hover:border-slate-600 hover:bg-slate-800 text-[11.5px] font-medium text-slate-200 cursor-default">
                            Save
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-600 whitespace-nowrap">{act ? 'Turn on to save' : 'Nothing yet'}</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </ToolWindow>
  );
};

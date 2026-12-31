import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, ExternalLink, FileText, Film, FolderOpen, ListChecks, Loader2, TriangleAlert, Upload } from 'lucide-react';
import { ToolWindow, toolPrimaryButton, toolSecondaryButton } from './ToolWindow';
import { StatusPill } from './ClickupTasks';
import {
  cancelVideoFetch,
  hasScript,
  openOutside,
  scriptForPaste,
  startVideoFetch,
  takeFetchedVideo,
  videoFetchState,
  videoFileName,
  videoToolReady,
  type ClickupTask,
} from '../services/clickup';
import { categoryById, languageCode, tryBuildArchive } from '../server/lib/archiveNamer.js';
import { lastRoot } from '../services/archive';

/*
 * Opening a ClickUp task (Mock B, 2026-12-13): what came from the task on the
 * left, what is being brought in on the right (the original video, fetched
 * from the task's link; the translated script, dropped from its Drive folder;
 * the archive name), then Start opens the project. Any file can stand in for
 * the fetched video.
 */

type Fetch =
  | { state: 'checking' }
  | { state: 'no-tool' }
  | { state: 'no-link' }
  | { state: 'running'; id: string; share: number }
  | { state: 'done'; file: File }
  | { state: 'error'; message: string };

const mb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1048576))} MB`;
const INSTALL = 'winget install yt-dlp.yt-dlp';

export const ClickupImportWindow: React.FC<{
  task: ClickupTask;
  onClose: () => void;
  onStart: (file: File, task: ClickupTask, script: File | null) => void;
}> = ({ task, onClose, onStart }) => {
  const [fetch, setFetch] = useState<Fetch>({ state: 'checking' });
  const [own, setOwn] = useState<File | null>(null);
  const [script, setScript] = useState<File | null>(null);
  const [scriptError, setScriptError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<'video' | 'script' | null>(null);
  const [copied, setCopied] = useState(false);
  const fetchId = useRef<string | null>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const scriptInput = useRef<HTMLInputElement>(null);

  const start = async () => {
    if (!task.video.id || !['YT', 'IG'].includes(task.video.platform)) return setFetch({ state: 'no-link' });
    setFetch({ state: 'checking' });
    try {
      const tool = await videoToolReady();
      if (!tool.ytDlp) return setFetch({ state: 'no-tool' });
      const { id } = await startVideoFetch(task.link);
      fetchId.current = id;
      setFetch({ state: 'running', id, share: 0 });
    } catch (e: any) {
      setFetch({ state: 'error', message: e?.message || 'The video could not be fetched.' });
    }
  };

  useEffect(() => {
    void start();
    return () => {
      // Closing before Start drops the half-fetched video.
      if (fetchId.current) void cancelVideoFetch(fetchId.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.id]);

  // Follows the fetch until it is done.
  useEffect(() => {
    if (fetch.state !== 'running') return;
    let stop = false;
    const tick = async () => {
      try {
        const s = await videoFetchState(fetch.id);
        if (stop) return;
        if (s.state === 'done' && s.name) {
          const file = await takeFetchedVideo(fetch.id, videoFileName(task));
          fetchId.current = null;
          if (!stop) setFetch({ state: 'done', file });
        } else if (s.state === 'error') {
          fetchId.current = null;
          setFetch({ state: 'error', message: s.error || 'The video could not be fetched.' });
        } else {
          setFetch((f) => (f.state === 'running' ? { ...f, share: s.share } : f));
          setTimeout(tick, 700);
        }
      } catch (e: any) {
        if (!stop) setFetch({ state: 'error', message: e?.message || 'The video could not be fetched.' });
      }
    };
    const t = setTimeout(tick, 500);
    return () => {
      stop = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetch.state === 'running' ? fetch.id : null]);

  const takeScript = async (file: File) => {
    setScriptError(null);
    if (!/\.(docx|txt|srt|vtt|json)$/i.test(file.name)) return setScriptError('A Word, text or SRT file, please.');
    try {
      setScript(await scriptForPaste(file));
    } catch {
      setScriptError(`${file.name} could not be read.`);
    }
  };

  const video = own ?? (fetch.state === 'done' ? fetch.file : null);
  const plan = useMemo(() => {
    const cat = categoryById(task.archive.category);
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const built = tryBuildArchive(task.archive.category, { date, ...task.archive.fields });
    return { cat, folder: (built.result?.folder as string | undefined) ?? null, error: built.error as string | null };
  }, [task]);
  const root = lastRoot();

  const row = 'flex items-start justify-between gap-3 py-2 border-b border-dashed border-slate-800 last:border-0 text-[12.5px]';
  const section = 'rounded-xl border border-slate-800 bg-slate-950/40 p-3.5';
  const heading = 'text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1.5';

  const onDrop = (kind: 'video' | 'script') => (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(null);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (kind === 'script') void takeScript(file);
    else setOwn(file);
  };

  return (
    <ToolWindow
      onClose={onClose}
      title={task.englishTitle || task.name}
      subtitle={
        <span className="inline-flex items-center gap-2">
          From ClickUp <StatusPill status={task.status} color={task.statusColor} />
        </span>
      }
      icon={ListChecks}
      tone="violet"
      widthClassName="max-w-[52rem]"
      headerExtra={
        <button type="button" onClick={() => openOutside(task.url)} className={`${toolSecondaryButton} !h-8 !text-[12px]`}>
          <ExternalLink className="w-3.5 h-3.5" /> ClickUp
        </button>
      }
      footer={
        <div className="flex items-center gap-2 w-full">
          <input
            ref={videoInput}
            type="file"
            accept="video/*,audio/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) setOwn(f);
              e.target.value = '';
            }}
          />
          <button type="button" className={toolSecondaryButton} onClick={() => videoInput.current?.click()}>
            <Upload className="w-4 h-4" /> Use my own file
          </button>
          <span className="flex-1 text-[12px] text-slate-500 truncate">
            {video ? 'Then: Transcribe → place the script → Dub & sync' : 'Start opens the project once the video is in.'}
          </span>
          <button type="button" className={toolSecondaryButton} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={toolPrimaryButton} disabled={!video} onClick={() => video && onStart(video, task, script)}>
            Start
          </button>
        </div>
      }
    >
      <div className="px-5 py-4 grid md:grid-cols-2 gap-4">
        {/* From the task */}
        <div className={section}>
          <p className={heading}>From the task</p>
          <div className={row}>
            <span className="text-slate-400">Video</span>
            <span className="font-mono text-slate-100 text-right break-all">{task.video.id || '—'}</span>
          </div>
          <div className={row}>
            <span className="text-slate-400">Type</span>
            <span className="text-slate-100 text-right">
              {task.kind || '—'} → {plan.cat ? `${plan.cat.ref} ${plan.cat.id === 'instagram' ? 'Instagram' : 'Dubbed YouTube'}` : '—'}
            </span>
          </div>
          <div className={row}>
            <span className="text-slate-400">Dub language</span>
            <span className="text-slate-100">
              {task.language || 'Not on the task'}
              {task.language && <span className="text-slate-500"> · {languageCode(task.language)}</span>}
            </span>
          </div>
          {task.localTitle && (
            <div className={row}>
              <span className="text-slate-400 shrink-0">Title</span>
              <span className="text-slate-100 text-right">{task.localTitle}</span>
            </div>
          )}
          {task.thumbnailText && (
            <div className={row}>
              <span className="text-slate-400 shrink-0">Thumbnail</span>
              <span className="text-slate-100 text-right">{task.thumbnailText}</span>
            </div>
          )}
          {task.due && (
            <div className={row}>
              <span className="text-slate-400">Due</span>
              <span className="text-slate-100">{new Date(`${task.due}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
            </div>
          )}
        </div>

        {/* Bringing in */}
        <div className="space-y-3 min-w-0">
          {/* The video */}
          <div
            className={`${section} ${dragOver === 'video' ? '!border-violet-500/60 !bg-violet-500/10' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver('video');
            }}
            onDragLeave={() => setDragOver(null)}
            onDrop={onDrop('video')}
          >
            <div className="flex items-center gap-2.5">
              <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${video ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
                {video ? <Check className="w-4 h-4" /> : <Film className="w-4 h-4" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium text-slate-100">
                  {own ? 'Your file' : video ? 'Video fetched' : task.video.platform === 'IG' ? 'Video from Instagram' : 'Video from YouTube'}
                </span>
                <span className="block text-[11.5px] text-slate-500 truncate">
                  {video
                    ? `${video.name} · ${mb(video.size)}`
                    : fetch.state === 'running'
                      ? `${Math.round(fetch.share * 100)}%`
                      : fetch.state === 'checking'
                        ? 'Starting…'
                        : 'Drop a file here, or use your own'}
                </span>
              </span>
              {fetch.state === 'running' && !own && <Loader2 className="w-4 h-4 text-violet-300 animate-spin" />}
            </div>
            {/* Its place stays when the video is here: the script card under it does not move up */}
            {!own && (fetch.state === 'running' || fetch.state === 'checking' || video) && (
              <div className={`mt-2.5 h-1.5 rounded-full bg-slate-800 overflow-hidden ${video ? 'invisible' : ''}`}>
                <div className="h-full bg-violet-500 transition-[width] duration-500" style={{ width: fetch.state === 'running' ? `${Math.max(3, Math.round(fetch.share * 100))}%` : 0 }} />
              </div>
            )}
            {!own && fetch.state === 'no-tool' && (
              <div className="mt-2.5 rounded-lg border border-amber-500/30 bg-amber-500/[0.06] p-2.5 text-[12px] text-amber-100">
                <p>To fetch videos from a link, yt-dlp must be installed once. Run this in a terminal, then Try again:</p>
                <div className="mt-1.5 flex items-center gap-2">
                  <code className="flex-1 min-w-0 truncate px-2 py-1 rounded bg-slate-950/70 font-mono text-[11.5px] text-slate-200">{INSTALL}</code>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(INSTALL);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                    className="h-7 px-2 rounded-md border border-slate-700 hover:bg-slate-800 text-[11.5px] text-slate-200 inline-flex items-center gap-1 cursor-default"
                  >
                    {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />} {copied ? 'Copied' : 'Copy'}
                  </button>
                  <button type="button" onClick={() => void start()} className="h-7 px-2 rounded-md border border-slate-700 hover:bg-slate-800 text-[11.5px] text-slate-200 cursor-default">
                    Try again
                  </button>
                </div>
              </div>
            )}
            {!own && fetch.state === 'no-link' && (
              <p className="mt-2 flex items-start gap-1.5 text-[12px] text-amber-300">
                <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-px" /> The task has no YouTube or Instagram link. Use your own file.
              </p>
            )}
            {!own && fetch.state === 'error' && (
              <div className="mt-2 flex items-start gap-1.5 text-[12px] text-rose-300">
                <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-px" />
                <span className="flex-1">{fetch.message}</span>
                <button type="button" onClick={() => void start()} className="shrink-0 underline underline-offset-2 hover:text-rose-200 cursor-default">
                  Try again
                </button>
              </div>
            )}
          </div>

          {/* The script */}
          <div
            className={`${section} ${dragOver === 'script' ? '!border-violet-500/60 !bg-violet-500/10' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver('script');
            }}
            onDragLeave={() => setDragOver(null)}
            onDrop={onDrop('script')}
          >
            <input
              ref={scriptInput}
              type="file"
              accept=".docx,.txt,.srt,.vtt,.json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void takeScript(f);
                e.target.value = '';
              }}
            />
            <div className="flex items-center gap-2.5">
              <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${script ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
                {script ? <Check className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium text-slate-100">{task.language || 'Translated'} script</span>
                <span className="block text-[11.5px] text-slate-500 truncate">
                  {script ? `${script.name} · placed on the lines after Transcribe` : hasScript(task) ? 'In the task’s Drive folder: download it, drop it here' : 'The task has no script folder · optional'}
                </span>
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {hasScript(task) && (
                <button type="button" onClick={() => openOutside(task.scriptLink)} className="h-7 px-2.5 rounded-md border border-slate-700 hover:bg-slate-800 text-[11.5px] text-slate-200 inline-flex items-center gap-1.5 cursor-default">
                  <FolderOpen className="w-3.5 h-3.5" /> Open Drive folder
                </button>
              )}
              <button type="button" onClick={() => scriptInput.current?.click()} className="h-7 px-2.5 rounded-md border border-slate-700 hover:bg-slate-800 text-[11.5px] text-slate-200 inline-flex items-center gap-1.5 cursor-default">
                <Download className="w-3.5 h-3.5" /> {script ? 'Another file…' : 'Add script file…'}
              </button>
            </div>
            {scriptError && <p className="mt-2 text-[12px] text-rose-300">{scriptError}</p>}
          </div>

          {/* The archive name */}
          <div className={section}>
            <div className="flex items-center gap-2.5">
              <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${plan.folder ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>
                {plan.folder ? <Check className="w-4 h-4" /> : <TriangleAlert className="w-4 h-4" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium text-slate-100">Archive name</span>
                <span className="block font-mono text-[11px] text-slate-400 truncate" title={plan.folder ?? undefined}>
                  {plan.folder ?? plan.error ?? 'Finish it in the Archive window'}
                </span>
              </span>
            </div>
            <p className="mt-1.5 text-[11.5px] text-slate-500">
              {root ? `Exports go to ${root} from the start.` : 'Pick the archive folder in the Archive window to save exports there.'}
            </p>
          </div>
        </div>
      </div>
    </ToolWindow>
  );
};

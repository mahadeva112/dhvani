import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plug } from 'lucide-react';
import { ToolWindow, toolPrimaryButton, toolSecondaryButton } from './ToolWindow';
import { loadAiAccess, saveAiAccess, type AiAccess } from '../services/appBridge';

const ACCESS_CHOICES: { value: AiAccess; label: string; hint: string }[] = [
  { value: 'edit', label: 'Change projects', hint: 'They open files, transcribe and change lines here. Each change is marked AI and can be undone.' },
  { value: 'read', label: 'Look only', hint: 'They can read projects and lines, but change nothing.' },
  { value: 'off', label: 'Off', hint: 'They cannot reach projects in this app.' },
];

/**
 * Use from AI apps: puts Dhvani's MCP server into Claude Desktop, Antigravity,
 * Codex or Cursor with one click, so those apps can transcribe, translate an
 * SRT, speak a line and time dub subtitles through the Dhvani that is open.
 * Desktop app only: the main process writes each app's config file
 * (desktop/aiApps.cjs) and keeps it pointed at Dhvani after every update.
 */

export interface AiAppConnection {
  id: string;
  label: string;
  installed: boolean;
  file: string;
  connected: boolean;
  /** The entry runs this Dhvani (not an older copy). */
  current: boolean;
  /** A dhvani entry written by hand (e.g. to a source folder); left alone. */
  ownedByHand: boolean;
  error: string | null;
}

interface AiAppsAnswer {
  ok: boolean;
  error?: string;
  apps: AiAppConnection[];
}

type DesktopAiApps = {
  list: () => Promise<AiAppsAnswer>;
  connect: (id: string) => Promise<AiAppsAnswer>;
  disconnect: (id: string) => Promise<AiAppsAnswer>;
  showFile: (file: string) => Promise<void>;
};

const desktopAiApps = () =>
  typeof window !== 'undefined' ? (window as unknown as { dhvaniAiApps?: DesktopAiApps }).dhvaniAiApps : undefined;

/** Only the desktop app can write other apps' settings. */
export const aiAppsSupported = () => Boolean(desktopAiApps());

const OPEN_AI_APPS_EVENT = 'dhvani:open-ai-apps';
const CHANGED_EVENT = 'dhvani:ai-apps-changed';
export const openAiApps = () => window.dispatchEvent(new CustomEvent(OPEN_AI_APPS_EVENT));

/** The apps and how each is connected; null until read, or in a browser. */
export const useAiApps = () => {
  const [apps, setApps] = useState<AiAppConnection[] | null>(null);
  const reload = useCallback(() => {
    desktopAiApps()
      ?.list()
      .then((answer) => setApps(answer.apps))
      .catch(() => {});
  }, []);
  useEffect(() => {
    reload();
    const onChange = (event: Event) => setApps((event as CustomEvent<AiAppConnection[]>).detail);
    window.addEventListener(CHANGED_EVENT, onChange);
    return () => window.removeEventListener(CHANGED_EVENT, onChange);
  }, [reload]);
  return { apps, reload };
};

/** What Tools and settings shows under the row. */
export const aiAppsSummary = (apps: AiAppConnection[] | null) => {
  if (!apps) return null;
  const on = apps.filter((a) => a.connected);
  return on.length ? on.map((a) => a.label).join(', ') : 'Not connected';
};

const statusOf = (app: AiAppConnection): { text: string; tone: string } => {
  if (app.error) return { text: app.error, tone: 'text-rose-300' };
  if (app.ownedByHand) return { text: 'Set up by hand for another copy of Dhvani. Connect to use this one.', tone: 'text-amber-300' };
  if (app.connected && !app.current) return { text: 'Points at an older Dhvani. Connect again to fix.', tone: 'text-amber-300' };
  if (app.connected) return { text: 'Connected. Restart the app if it was open.', tone: 'text-emerald-300' };
  if (!app.installed) return { text: 'Not found on this computer.', tone: 'text-slate-500' };
  return { text: 'Not connected.', tone: 'text-slate-400' };
};

/** The window, opened from Tools and settings. */
export const AiAppsWindow: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { apps, reload } = useAiApps();
  const bridge = desktopAiApps();
  const [access, setAccess] = useState<AiAccess>(loadAiAccess);

  useEffect(() => {
    const onOpen = () => {
      setError(null);
      reload();
      setOpen(true);
    };
    window.addEventListener(OPEN_AI_APPS_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_AI_APPS_EVENT, onOpen);
  }, [reload]);

  if (!open || !bridge) return null;
  const close = () => setOpen(false);

  const act = async (app: AiAppConnection, connect: boolean) => {
    setBusy(app.id);
    setError(null);
    try {
      const answer = connect ? await bridge.connect(app.id) : await bridge.disconnect(app.id);
      window.dispatchEvent(new CustomEvent(CHANGED_EVENT, { detail: answer.apps }));
      if (!answer.ok) setError(answer.error ?? 'That did not work.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  return createPortal(
    <ToolWindow
      onClose={close}
      title="Use from AI apps"
      subtitle="Let Claude, Antigravity, Codex or Cursor use Dhvani's tools"
      icon={Plug}
      tone="slate"
      widthClassName="max-w-[34rem]"
      bodyClassName="px-5 py-4"
      footer={
        <button type="button" onClick={close} className={toolPrimaryButton}>
          Done
        </button>
      }
    >
      <div className="grid gap-2">
        {(apps ?? []).map((app) => {
          const status = statusOf(app);
          const fine = app.connected && app.current && !app.error;
          return (
            <div key={app.id} className="flex items-center gap-3 rounded-xl border border-edge bg-slate-950/40 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-slate-100">{app.label}</div>
                <div className={`text-[12px] leading-snug ${status.tone}`}>{status.text}</div>
                {app.connected && (
                  <button
                    type="button"
                    onClick={() => bridge.showFile(app.file).catch(() => {})}
                    className="mt-0.5 text-[11px] text-slate-500 hover:text-slate-300 truncate max-w-full text-left cursor-default"
                    title={app.file}
                  >
                    Show settings file
                  </button>
                )}
              </div>
              {fine ? (
                <button type="button" disabled={busy !== null} onClick={() => act(app, false)} className={toolSecondaryButton}>
                  {busy === app.id ? 'Removing…' : 'Remove'}
                </button>
              ) : (
                <button type="button" disabled={busy !== null || Boolean(app.error)} onClick={() => act(app, true)} className={toolSecondaryButton}>
                  {busy === app.id ? 'Connecting…' : app.connected ? 'Connect again' : 'Connect'}
                </button>
              )}
            </div>
          );
        })}
        {apps === null && <p className="text-[13px] text-slate-400">Looking for AI apps…</p>}
      </div>
      {error && <p className="mt-3 text-[12.5px] text-rose-300">{error}</p>}
      <div className="mt-4 pt-4 border-t border-edge grid gap-2">
        <div className="text-[13px] font-medium text-slate-100">Projects in this app</div>
        <div role="radiogroup" aria-label="What AI apps may do with projects here" className="grid gap-1.5">
          {ACCESS_CHOICES.map((choice) => {
            const on = access === choice.value;
            return (
              <button
                key={choice.value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => {
                  setAccess(choice.value);
                  saveAiAccess(choice.value);
                }}
                className={`flex items-start gap-2.5 rounded-xl border px-3 py-2 text-left cursor-default transition-colors ${
                  on ? 'border-indigo-500/70 bg-indigo-950/30' : 'border-edge bg-slate-950/40 hover:bg-slate-900/60'
                }`}
              >
                <span className={`mt-[3px] w-3.5 h-3.5 shrink-0 rounded-full border-2 ${on ? 'border-indigo-400 bg-indigo-400 shadow-[inset_0_0_0_2px_#0b0c10]' : 'border-slate-600'}`} />
                <span className="min-w-0">
                  <span className="block text-[12.5px] text-slate-100">{choice.label}</span>
                  <span className="block text-[11.5px] leading-snug text-slate-500">{choice.hint}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="mt-4 pt-4 border-t border-edge grid gap-1.5 text-[12.5px] leading-relaxed text-slate-400">
        <p>
          After connecting, restart that app. Keep Dhvani open while it works: the tools use this app and the keys saved in it.
        </p>
        <p>
          What they can do: check the setup, list voices, transcribe a file, translate an SRT, speak a line, time a dub&apos;s subtitles,
          make a whole dub, dub many files into many languages at once, and read the log. With Change projects they also work right here: open a file as a project, transcribe it, and
          read and change its lines, with no upload by hand. Nothing is deleted or written over.
        </p>
        <p className="text-slate-500">ChatGPT in the browser cannot reach apps on this computer; use Codex instead.</p>
      </div>
    </ToolWindow>,
    document.body
  );
};

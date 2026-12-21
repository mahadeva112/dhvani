import { apiJson } from './apiClient';
import { docxText } from './docxText';

/*
 * ClickUp (Mock A + B + C, 2026-12-13): the team's Monthly Calendar as dub
 * jobs. Upload's From ClickUp tab lists the tasks (A); opening one fetches its
 * original video and fills the archive name (B); inside the project a ClickUp
 * chip shows the task and logs the dub back to it (C).
 */

/** A task as server/lib/clickupTask.js reads it. */
export interface ClickupTask {
  id: string;
  name: string;
  url: string;
  status: string;
  statusColor: string;
  due: string;
  listId: string;
  kind: string;
  link: string;
  video: { id: string; platform: string; channel: string };
  scriptLink: string;
  language: string;
  englishTitle: string;
  localTitle: string;
  thumbnailText: string;
  logsFieldId: string;
  logs: string;
  archive: { category: string; fields: Record<string, string> };
  /** Who the task is given to. */
  assignees?: { name: string; initials: string; color: string }[];
  /** Every custom field, for the expert view's Fields tab. */
  fields?: ClickupField[];
  /** Time everyone tracked on the task, in ms. */
  timeSpent?: number;
  teamId?: string;
  updatedAt?: number;
}

/** One custom field as the expert view shows and edits it. */
export interface ClickupField {
  id: string;
  name: string;
  type: string;
  text: string;
  /** The language its name gives ("Logs (Oriya)" → Odia), or ''. */
  language: string;
  editable: boolean;
  options?: { id: string; name: string; color: string }[];
}

export interface ClickupComment {
  id: string;
  text: string;
  user: string;
  initials: string;
  color: string;
  at: number;
}

export interface ClickupTimeEntry {
  id: string;
  start: number;
  duration: number;
  running: boolean;
  note: string;
  user: string;
  taskId: string;
}

export interface ClickupTime {
  total: number;
  entries: ClickupTimeEntry[];
  /** The token owner's running timer, on this task or another. */
  running: ClickupTimeEntry | null;
}

export interface ClickupStatus {
  status: string;
  color: string;
  type: string;
}

/** Kept with the project (BatchJob.clickup): which task it came from. */
export interface ProjectClickup {
  taskId: string;
  name: string;
  url: string;
  status: string;
  statusColor?: string;
  scriptLink?: string;
  link?: string;
  /** When the dub was last logged to the task. */
  loggedAt?: number;
}

export const clickupSetup = () => apiJson<{ connected: boolean; viewId: string }>('/clickup/setup', { method: 'GET' });
export const connectClickup = (token: string, viewId?: string) =>
  apiJson<{ connected: boolean; viewId: string; user: string | null }>('/clickup/setup', { body: { token, viewId } }).then((r) => {
    forgetClickupList(r.connected);
    return r;
  });
export const disconnectClickup = () =>
  apiJson<{ connected: boolean }>('/clickup/setup', { method: 'DELETE' }).then((r) => {
    forgetClickupList(r.connected);
    return r;
  });
export type ClickupList = { tasks: ClickupTask[]; statuses: ClickupStatus[]; viewId: string };
const fetchClickupList = () => apiJson<ClickupList>('/clickup/tasks', { method: 'GET' });

/*
 * The task list is read once and kept for this run of the app. Before, every
 * visit to the Upload page (and every Expert view) read the whole ClickUp view
 * again, page by page. Now a visit shows the kept list at once; it is read
 * again only by the refresh button, after a change made here, or when it is
 * older than LIST_FRESH_MS. Two readers at the same moment share one request.
 */
const LIST_FRESH_MS = 10 * 60 * 1000;
let keptList: { data: ClickupList; at: number } | null = null;
let listInFlight: Promise<ClickupList> | null = null;
let keptConnected: boolean | null = null;

/** The kept list, if any, without asking ClickUp. */
export const keptClickupList = () => keptList?.data ?? null;
/** When the kept list was read, or 0. */
export const keptClickupListAt = () => keptList?.at ?? 0;
/** Whether ClickUp was connected when last asked this run, or null. */
export const keptClickupConnected = () => keptConnected;

/** The task list: the kept one while it is fresh, read from ClickUp when `fresh` or old. */
export const listClickupTasks = (opts: { fresh?: boolean } = {}): Promise<ClickupList> => {
  if (!opts.fresh && keptList && Date.now() - keptList.at < LIST_FRESH_MS) return Promise.resolve(keptList.data);
  if (listInFlight) return listInFlight;
  listInFlight = fetchClickupList()
    .then((data) => {
      keptList = { data, at: Date.now() };
      keptConnected = true;
      return data;
    })
    .finally(() => {
      listInFlight = null;
    });
  return listInFlight;
};

/** A task changed here (field, log, status): the kept list takes the new copy. */
export const keepClickupTask = (task: ClickupTask) => {
  if (!keptList) return;
  keptList = { ...keptList, data: { ...keptList.data, tasks: keptList.data.tasks.map((t) => (t.id === task.id ? task : t)) } };
};

/** Connected or not, asked once a run (connecting or disconnecting here updates it). */
export const clickupConnected = async (): Promise<boolean> => {
  if (keptConnected !== null) return keptConnected;
  const s = await clickupSetup();
  keptConnected = s.connected;
  return s.connected;
};
export const forgetClickupList = (connected: boolean | null = null) => {
  keptList = null;
  keptConnected = connected;
};
export const readClickupTask = (id: string) => apiJson<{ task: ClickupTask; statuses: ClickupStatus[] }>(`/clickup/task/${encodeURIComponent(id)}`, { method: 'GET' });
export const logToClickup = (id: string, text: string, status?: string) =>
  apiJson<{ task: ClickupTask }>(`/clickup/task/${encodeURIComponent(id)}/log`, { body: { text, status: status || undefined } }).then((r) => {
    keepClickupTask(r.task);
    return r;
  });

/* Expert view: fields, comments and time on one task. */
export const setTaskField = (id: string, fieldId: string, value: string) =>
  apiJson<{ task: ClickupTask }>(`/clickup/task/${encodeURIComponent(id)}/field`, { body: { fieldId, value } }).then((r) => {
    keepClickupTask(r.task);
    return r;
  });
export const readTaskComments = (id: string) =>
  apiJson<{ comments: ClickupComment[] }>(`/clickup/task/${encodeURIComponent(id)}/comments`, { method: 'GET' });
export const addTaskComment = (id: string, text: string) =>
  apiJson<{ comments: ClickupComment[] }>(`/clickup/task/${encodeURIComponent(id)}/comment`, { body: { text } });
export const readTaskTime = (id: string) => apiJson<ClickupTime>(`/clickup/task/${encodeURIComponent(id)}/time`, { method: 'GET' });
export const setTaskTimer = (id: string, action: 'start' | 'stop') =>
  apiJson<ClickupTime>(`/clickup/task/${encodeURIComponent(id)}/timer`, { body: { action } });

/** Opens the ClickUp expert view (table + task panel): App listens. */
export const OPEN_CLICKUP_EXPERT_EVENT = 'dhvani:open-clickup-expert';
export const openClickupExpert = () => window.dispatchEvent(new CustomEvent(OPEN_CLICKUP_EXPERT_EVENT));

export const videoToolReady = () => apiJson<{ ytDlp: boolean }>('/clickup/video-tool', { method: 'GET' });
export const startVideoFetch = (url: string) => apiJson<{ id: string }>('/clickup/video', { body: { url } });
export const videoFetchState = (id: string) =>
  apiJson<{ state: 'running' | 'done' | 'error' | 'cancelled'; share: number; error: string | null; name: string | null; bytes: number }>(`/clickup/video/${id}`, {
    method: 'GET',
  });
export const cancelVideoFetch = (id: string) => apiJson(`/clickup/video/${id}`, { method: 'DELETE' }).catch(() => {});

/** The fetched video as a File, ready to open like a dropped one. */
export const takeFetchedVideo = async (id: string, name: string): Promise<File> => {
  const res = await fetch(`/api/clickup/video/${id}/file`);
  if (!res.ok) throw new Error('The fetched video could not be read.');
  const blob = await res.blob();
  return new File([blob], name, { type: 'video/mp4' });
};

/** The project's link to its task. */
export const projectClickup = (task: ClickupTask): ProjectClickup => ({
  taskId: task.id,
  name: task.name,
  url: task.url,
  status: task.status,
  statusColor: task.statusColor,
  scriptLink: task.scriptLink || undefined,
  link: task.link || undefined,
});

/** "Hindi script ready" in a task's own words: a Drive folder for the script. */
export const hasScript = (task: ClickupTask) => /drive\.google\.com|docs\.google\.com/.test(task.scriptLink);

/** Statuses after which a task has nothing left to dub. */
export const isDoneStatus = (status: string) => /deliver|final|complete|closed|done$/i.test(status) && !/translation done|proofing done/i.test(status);

/** The file name a task's video is opened under: its title, readable. */
export const videoFileName = (task: ClickupTask) =>
  `${(task.englishTitle || task.name).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || task.video.id}.mp4`;

/** Opens a page in the system browser (Electron) or a new tab. */
export const openOutside = (url: string) => {
  window.open(url, '_blank', 'noopener');
};

/*
 * The script a task brings: dropped (or picked) in the ClickUp window and
 * handed to Paste script once the transcript is in. Kept for this session
 * only; a project opened again later takes the file again.
 */
const pendingScripts = new Map<string, File>();
export const keepTaskScript = (jobId: string, file: File) => pendingScripts.set(jobId, file);
export const taskScriptFor = (jobId: string | undefined | null) => (jobId ? pendingScripts.get(jobId) ?? null : null);
export const dropTaskScript = (jobId: string) => pendingScripts.delete(jobId);

/** A script file as Paste script takes it: Word files read to plain text first. */
export const scriptForPaste = async (file: File): Promise<File> =>
  /\.docx$/i.test(file.name) ? new File([await docxText(file)], file.name.replace(/\.docx$/i, '.txt'), { type: 'text/plain' }) : file;

/** Opens Paste script with a file or text: ExpressDubWizard listens. */
export const PASTE_SCRIPT_EVENT = 'dhvani:paste-script';
export const pasteScript = (detail: { file?: File; text?: string }) => window.dispatchEvent(new CustomEvent(PASTE_SCRIPT_EVENT, { detail }));

/** A project's ClickUp link changed (status, logged): App keeps it on the job. */
export const CLICKUP_CHANGED_EVENT = 'dhvani:clickup-changed';

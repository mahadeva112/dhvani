import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiError, badRequest } from '../errors.js';
import { clickupConfig, saveStoredKeys } from '../env.js';
import { ffmpegBinary } from '../lib/media.js';
import { extractVideoId } from '../lib/archiveNamer.js';
import { fieldValue, logLine, readComment, readTask, readTimeEntry, withLogLine } from '../lib/clickupTask.js';

/**
 * ClickUp: the team's Monthly Calendar as a list of dub jobs. A task opens as
 * a project with its archive name filled in, its original video fetched from
 * the task's link, and its script folder one click away. When the dub is done,
 * a line goes into the task's Logs; its status changes only when the user
 * picks one. The token stays on this machine, and only this machine may use it.
 */
export const clickupRouter = Router();

const API = 'https://api.clickup.com/api/v2';

const isLoopback = (req) => {
  const address = (req.socket?.remoteAddress || req.ip || '').replace(/^::ffff:/, '');
  return address === '127.0.0.1' || address === '::1' || address.startsWith('127.');
};
const localOnly = (req) => {
  if (!isLoopback(req)) throw new ApiError('ClickUp works only on the machine running Dhvani.', { status: 403, code: 'remote_clickup_forbidden' });
  if (req.get('sec-fetch-site') === 'cross-site') throw new ApiError('Refused: the request came from another site.', { status: 403, code: 'cross_site' });
};

/** One ClickUp API call, its errors in words a person can act on. */
const clickup = async (pathname, { method = 'GET', body, token = clickupConfig().token } = {}) => {
  if (!token) throw new ApiError('Connect ClickUp first: paste your ClickUp token.', { status: 400, code: 'clickup_not_connected' });
  let res;
  try {
    res = await fetch(`${API}${pathname}`, {
      method,
      headers: { Authorization: token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new ApiError('Could not reach ClickUp. Check the internet connection.', { status: 502, code: 'clickup_unreachable' });
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) throw new ApiError('ClickUp did not accept the token. Paste a new one.', { status: 401, code: 'clickup_bad_token' });
  if (!res.ok) throw new ApiError(`ClickUp said: ${data.err || res.statusText}`, { status: 502, code: 'clickup_error' });
  return data;
};

/** A list's statuses in their order. Empty when the list cannot be read. */
const listStatuses = async (listId) => {
  if (!listId) return [];
  try {
    const list = await clickup(`/list/${encodeURIComponent(listId)}`);
    return (list.statuses || [])
      .slice()
      .sort((x, y) => (x.orderindex ?? 0) - (y.orderindex ?? 0))
      .map((st) => ({ status: String(st.status), color: String(st.color || ''), type: String(st.type || '') }));
  } catch {
    return [];
  }
};

/** GET /api/clickup/setup: connected or not, and which view. Never the token. */
clickupRouter.get(
  '/clickup/setup',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const { token, viewId } = clickupConfig();
    res.json({ connected: Boolean(token), viewId });
  })
);

/** POST /api/clickup/setup {token?, viewId?}: checks the token with ClickUp, then keeps it. */
clickupRouter.post(
  '/clickup/setup',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const token = String(req.body?.token ?? '').trim();
    const viewRaw = String(req.body?.viewId ?? '').trim();
    // A pasted view link works as well as its id.
    const viewId = (/\/v\/l\/([A-Za-z0-9-]+)/.exec(viewRaw) || [])[1] || viewRaw;
    if (viewId && !/^[A-Za-z0-9-]{3,40}$/.test(viewId)) throw badRequest('That is not a ClickUp view link.');
    let user = null;
    if (token) {
      const me = await clickup('/user', { token });
      user = me.user?.username || null;
    }
    await saveStoredKeys({ ...(token ? { clickupToken: token } : {}), ...(viewId ? { clickupViewId: viewId } : {}) });
    res.json({ connected: Boolean(clickupConfig().token), viewId: clickupConfig().viewId, user });
  })
);

/** DELETE /api/clickup/setup: forgets the token. */
clickupRouter.delete(
  '/clickup/setup',
  asyncHandler(async (req, res) => {
    localOnly(req);
    await saveStoredKeys({ clickupToken: null });
    res.json({ connected: Boolean(clickupConfig().token) });
  })
);

/** GET /api/clickup/tasks: every task the view shows, read, with the list's statuses in order. */
clickupRouter.get(
  '/clickup/tasks',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const { viewId } = clickupConfig();
    const raw = [];
    for (let page = 0; page < 20; page += 1) {
      const data = await clickup(`/view/${encodeURIComponent(viewId)}/task?page=${page}`);
      raw.push(...(data.tasks || []));
      if (data.last_page !== false || !(data.tasks || []).length) break;
    }
    const tasks = raw.map(readTask);
    const statuses = await listStatuses(tasks.find((t) => t.listId)?.listId);
    res.json({ tasks, statuses, viewId });
  })
);

/** GET /api/clickup/task/:id: one task, fresh. */
clickupRouter.get(
  '/clickup/task/:id',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const id = String(req.params.id);
    if (!/^[A-Za-z0-9_-]{4,40}$/.test(id)) throw badRequest('That is not a ClickUp task.');
    const task = readTask(await clickup(`/task/${encodeURIComponent(id)}`));
    res.json({ task, statuses: await listStatuses(task.listId) });
  })
);

/**
 * POST /api/clickup/task/:id/log {text, status?}: puts a line on top of the
 * task's Logs, and moves it to `status` when one is given.
 */
clickupRouter.post(
  '/clickup/task/:id/log',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const id = String(req.params.id);
    if (!/^[A-Za-z0-9_-]{4,40}$/.test(id)) throw badRequest('That is not a ClickUp task.');
    const text = String(req.body?.text || '').trim().slice(0, 500);
    const status = String(req.body?.status || '').trim();
    if (!text && !status) throw badRequest('Nothing to log.');
    let task = readTask(await clickup(`/task/${encodeURIComponent(id)}`));
    if (text) {
      if (!task.logsFieldId) throw badRequest('This task has no Logs field.');
      const value = withLogLine(task.logs, logLine(text));
      await clickup(`/task/${encodeURIComponent(id)}/field/${encodeURIComponent(task.logsFieldId)}`, { method: 'POST', body: { value } });
    }
    if (status && status !== task.status) await clickup(`/task/${encodeURIComponent(id)}`, { method: 'PUT', body: { status } });
    task = readTask(await clickup(`/task/${encodeURIComponent(id)}`));
    res.json({ task });
  })
);

/* ── Expert view: fields, comments and time on one task ───────────────────── */

const taskIdOf = (req) => {
  const id = String(req.params.id);
  if (!/^[A-Za-z0-9_-]{4,40}$/.test(id)) throw badRequest('That is not a ClickUp task.');
  return id;
};

/**
 * POST /api/clickup/task/:id/field {fieldId, value}: changes one custom field
 * the user edited in the expert view. Only text, link, number and dropdown
 * fields; the task comes back fresh.
 */
clickupRouter.post(
  '/clickup/task/:id/field',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const id = taskIdOf(req);
    const fieldId = String(req.body?.fieldId || '');
    const raw = await clickup(`/task/${encodeURIComponent(id)}`);
    const field = (raw.custom_fields || []).find((f) => String(f.id) === fieldId);
    let value;
    try {
      value = fieldValue(field, req.body?.value);
    } catch (e) {
      throw badRequest(e.message);
    }
    if (value === null) await clickup(`/task/${encodeURIComponent(id)}/field/${encodeURIComponent(fieldId)}`, { method: 'DELETE' });
    else await clickup(`/task/${encodeURIComponent(id)}/field/${encodeURIComponent(fieldId)}`, { method: 'POST', body: { value } });
    res.json({ task: readTask(await clickup(`/task/${encodeURIComponent(id)}`)) });
  })
);

/** GET /api/clickup/task/:id/comments: the task's comments, oldest first. */
const taskComments = async (id) => {
  const data = await clickup(`/task/${encodeURIComponent(id)}/comment`);
  return (data.comments || []).map(readComment).sort((a, b) => a.at - b.at);
};
clickupRouter.get(
  '/clickup/task/:id/comments',
  asyncHandler(async (req, res) => {
    localOnly(req);
    res.json({ comments: await taskComments(taskIdOf(req)) });
  })
);

/** POST /api/clickup/task/:id/comment {text}: adds a comment as the token's owner, without notifying everyone. */
clickupRouter.post(
  '/clickup/task/:id/comment',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const id = taskIdOf(req);
    const text = String(req.body?.text || '').trim().slice(0, 5000);
    if (!text) throw badRequest('Write something first.');
    await clickup(`/task/${encodeURIComponent(id)}/comment`, { method: 'POST', body: { comment_text: text, notify_all: false } });
    res.json({ comments: await taskComments(id) });
  })
);

/**
 * The time on a task: everyone's total, the token owner's own entries from the
 * last 90 days, and the owner's running timer (on this task or another).
 */
const taskTime = async (id) => {
  const raw = await clickup(`/task/${encodeURIComponent(id)}`);
  const team = String(raw.team_id || '');
  const total = Number(raw.time_spent) || 0;
  if (!team) return { total, entries: [], running: null };
  const now = Date.now();
  const [list, current] = await Promise.all([
    clickup(`/team/${encodeURIComponent(team)}/time_entries?task_id=${encodeURIComponent(id)}&start_date=${now - 90 * 86400000}&end_date=${now}`).catch(() => ({ data: [] })),
    clickup(`/team/${encodeURIComponent(team)}/time_entries/current`).catch(() => ({ data: null })),
  ]);
  const entries = (list.data || []).map(readTimeEntry).sort((a, b) => b.start - a.start);
  const running = current.data ? readTimeEntry(current.data) : null;
  return { total, entries, running: running && running.start ? running : null };
};
clickupRouter.get(
  '/clickup/task/:id/time',
  asyncHandler(async (req, res) => {
    localOnly(req);
    res.json(await taskTime(taskIdOf(req)));
  })
);

/** POST /api/clickup/task/:id/timer {action: 'start' | 'stop'}: the owner's ClickUp timer on this task. */
clickupRouter.post(
  '/clickup/task/:id/timer',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const id = taskIdOf(req);
    const action = String(req.body?.action || '');
    if (action !== 'start' && action !== 'stop') throw badRequest('Start or stop?');
    const raw = await clickup(`/task/${encodeURIComponent(id)}`);
    const team = String(raw.team_id || '');
    if (!team) throw badRequest('This task has no workspace, so its time cannot be tracked.');
    if (action === 'start') await clickup(`/team/${encodeURIComponent(team)}/time_entries/start`, { method: 'POST', body: { tid: id } });
    else await clickup(`/team/${encodeURIComponent(team)}/time_entries/stop`, { method: 'POST' });
    res.json(await taskTime(id));
  })
);

/* ── The original video, fetched from the task's link ─────────────────────── */

/** yt-dlp, wherever winget, scoop or pip put it. Null when it is not installed. */
let ytDlpPromise = null;
const probe = (bin) =>
  new Promise((resolve) => {
    const child = spawn(bin, ['--version'], { stdio: 'ignore', windowsHide: true });
    child.on('error', () => resolve(false));
    child.on('close', (code) => resolve(code === 0));
  });
export const findYtDlp = () => {
  if (ytDlpPromise) return ytDlpPromise;
  ytDlpPromise = (async () => {
    const home = os.homedir();
    const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const candidates = [
      process.env.YT_DLP_PATH,
      path.join(local, 'Microsoft', 'WinGet', 'Links', 'yt-dlp.exe'),
      path.join(home, 'scoop', 'shims', 'yt-dlp.exe'),
      '/opt/homebrew/bin/yt-dlp',
      '/usr/local/bin/yt-dlp',
    ].filter(Boolean);
    for (const c of candidates) if (fs.existsSync(c) && (await probe(c))) return c;
    if (await probe('yt-dlp')) return 'yt-dlp';
    return null;
  })().then((found) => {
    // Not found is asked again next time, so installing it needs no restart.
    if (!found) ytDlpPromise = null;
    return found;
  });
  return ytDlpPromise;
};

const fetches = new Map();
const fetchRoot = () => path.join(os.tmpdir(), 'dhvani-clickup-video');

/** GET /api/clickup/video-tool: whether videos can be fetched here. */
clickupRouter.get(
  '/clickup/video-tool',
  asyncHandler(async (req, res) => {
    localOnly(req);
    res.json({ ytDlp: Boolean(await findYtDlp()) });
  })
);

/** POST /api/clickup/video {url}: starts fetching the original video. */
clickupRouter.post(
  '/clickup/video',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const url = String(req.body?.url || '').trim();
    const video = extractVideoId(url);
    if (!['YT', 'IG'].includes(video.platform)) throw badRequest('Only YouTube and Instagram links can be fetched.');
    const bin = await findYtDlp();
    if (!bin) throw new ApiError('yt-dlp is not installed, so the video cannot be fetched.', { status: 409, code: 'yt_dlp_missing' });
    const ffmpeg = await ffmpegBinary();

    const id = Math.random().toString(36).slice(2, 10);
    const dir = path.join(fetchRoot(), id);
    await fs.promises.mkdir(dir, { recursive: true });
    const clean = video.platform === 'YT' ? `https://www.youtube.com/watch?v=${video.id}` : url;
    const args = [
      '--no-playlist',
      '--newline',
      '--no-part',
      '-f',
      'bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080][ext=mp4]/bv*[height<=1080]+ba/b',
      '--merge-output-format',
      'mp4',
      '-o',
      path.join(dir, `${video.id}.%(ext)s`),
      ...(ffmpeg && ffmpeg !== 'ffmpeg' ? ['--ffmpeg-location', ffmpeg] : []),
      clean,
    ];
    const job = { state: 'running', share: 0, file: null, error: null, child: null, dir };
    fetches.set(id, job);
    const child = spawn(bin, args, { windowsHide: true });
    job.child = child;
    let tail = '';
    const onText = (chunk) => {
      const text = String(chunk);
      tail = (tail + text).slice(-2000);
      for (const m of text.matchAll(/\[download\]\s+([\d.]+)%/g)) job.share = Math.max(job.share, Math.min(0.99, Number(m[1]) / 100));
    };
    child.stdout.on('data', onText);
    child.stderr.on('data', onText);
    child.on('error', () => {
      job.state = 'error';
      job.error = 'yt-dlp could not start.';
    });
    child.on('close', async (code) => {
      if (job.state === 'cancelled') return;
      const files = await fs.promises.readdir(dir).catch(() => []);
      const file = files.find((f) => /\.(mp4|mkv|webm|mov)$/i.test(f));
      if (code === 0 && file) {
        job.state = 'done';
        job.share = 1;
        job.file = path.join(dir, file);
      } else {
        job.state = 'error';
        const last = tail.split(/\r?\n/).filter((l) => /ERROR/.test(l)).pop();
        job.error = last ? last.replace(/^.*?ERROR:\s*/, '').slice(0, 300) : 'The video could not be fetched.';
      }
    });
    res.json({ id });
  })
);

const jobFor = (req) => {
  const job = fetches.get(String(req.params.id));
  if (!job) throw new ApiError('That fetch is gone. Start it again.', { status: 404, code: 'fetch_gone' });
  return job;
};

/** GET /api/clickup/video/:id: how far the fetch is. */
clickupRouter.get(
  '/clickup/video/:id',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const job = jobFor(req);
    const size = job.file ? (await fs.promises.stat(job.file).catch(() => null))?.size ?? 0 : 0;
    res.json({ state: job.state, share: job.share, error: job.error, name: job.file ? path.basename(job.file) : null, bytes: size });
  })
);

/** GET /api/clickup/video/:id/file: the fetched video, once. Its folder goes after it is read. */
clickupRouter.get(
  '/clickup/video/:id/file',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const job = jobFor(req);
    if (job.state !== 'done' || !job.file) throw new ApiError('The video is not ready yet.', { status: 409, code: 'fetch_not_ready' });
    res.setHeader('Content-Type', 'video/mp4');
    res.sendFile(job.file, (err) => {
      if (!err) {
        fetches.delete(String(req.params.id));
        void fs.promises.rm(job.dir, { recursive: true, force: true });
      }
    });
  })
);

/** DELETE /api/clickup/video/:id: stops a fetch and drops what it got. */
clickupRouter.delete(
  '/clickup/video/:id',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const job = fetches.get(String(req.params.id));
    if (job) {
      job.state = 'cancelled';
      try {
        job.child?.kill();
      } catch {
        /* already gone */
      }
      fetches.delete(String(req.params.id));
      setTimeout(() => void fs.promises.rm(job.dir, { recursive: true, force: true }), 1500);
    }
    res.json({ ok: true });
  })
);

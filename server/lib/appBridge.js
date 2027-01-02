import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

/*
 * AI apps working inside the open Dhvani window (Mock A + C, 2026-12-14).
 *
 * Projects live in the window's IndexedDB, which no outside process can open,
 * so the MCP server cannot change one itself. Instead it asks here: each call
 * becomes a command the window takes (it keeps one request waiting on
 * /agent/app/next), carries out with its own code — the same undo history,
 * saving and screens as a change made by hand — and answers. A call waits for
 * that answer, and fails plainly when no window is there to take it.
 *
 * Two windows on one backend (the app and a browser tab, say) each hold their
 * own open project, so commands must not be shared out between them: every
 * command goes to one window, the one the user used last, and it keeps them
 * for as long as it stays open. The others take nothing meanwhile.
 */

/** How long one waiting request from the window is held before it asks again. */
export const WAIT_MS = 25_000;
/** A window that asked this recently counts as open even between its requests. */
const SEEN_MS = 10_000;
/** How long a call waits for the window to answer; long enough to open a large file. */
export const CALL_MS = 120_000;
/** A media file handed to the window stays readable this long. */
const MEDIA_MS = 30 * 60_000;

const MEDIA_EXTENSIONS = new Set([
  '.mp4', '.mov', '.mkv', '.webm', '.m4v', '.avi', '.mxf', '.mpg', '.mpeg', '.mts', '.m2ts', '.ts', '.wmv', '.3gp', '.flv',
  '.wav', '.mp3', '.m4a', '.aac', '.flac', '.ogg', '.opus', '.aif', '.aiff', '.wma',
]);

const queue = [];
/** Requests from windows waiting for a command: { take, windowId }. */
const takers = [];
/** Commands handed out and not answered yet, by id: which window has each. */
const handedOut = new Map();
const waiting = new Map();
const media = new Map();
/** Windows that ask for commands, by id: when each first and last asked, and its turn in the order the user used them. */
const windows = new Map();
/** Windows that said they are gone: a request of theirs that arrives late takes nothing. */
const goneWindows = new Set();
let seenAt = 0;
let retryTimer = null;
/** Counts uses, so the latest one always wins even within one millisecond. */
let uses = 0;

const err = (message, status, code) => Object.assign(new Error(message), { status, code });

export const windowOpen = (now = Date.now()) => takers.length > 0 || handedOut.size > 0 || now - seenAt < SEEN_MS;

const noteWindow = (windowId, used, now = Date.now()) => {
  const entry = windows.get(windowId) || { since: now, seenAt: now, usedAt: 0 };
  entry.seenAt = now;
  if (used) entry.usedAt = ++uses;
  windows.set(windowId, entry);
};

/**
 * A window is still there while it waits for a command, is busy with one it
 * was handed (a long export asks nothing for a while), or asked recently.
 */
const windowAlive = (windowId, now) =>
  takers.some((t) => t.windowId === windowId) ||
  [...handedOut.values()].some((h) => h.windowId === windowId && waiting.has(h.command.id)) ||
  now - (windows.get(windowId)?.seenAt ?? 0) < SEEN_MS;

/** The window that takes commands: the one used last; of never-used ones, the first open. */
export const chosenWindow = (now = Date.now()) => {
  let best = null;
  for (const [windowId, entry] of windows) {
    if (!windowAlive(windowId, now)) {
      windows.delete(windowId);
      continue;
    }
    if (!best || entry.usedAt > best.entry.usedAt || (entry.usedAt === best.entry.usedAt && entry.since < best.entry.since)) {
      best = { windowId, entry };
    }
  }
  return best ? best.windowId : null;
};

/**
 * Hands the oldest command to the chosen window when it is waiting. When it
 * is not (busy, or gone without a word), the command waits; a look again
 * once a quiet window counts as gone lets another take over.
 */
const deliver = () => {
  while (queue.length) {
    if (!waiting.has(queue[0].id)) {
      queue.shift();
      continue;
    }
    const chosen = chosenWindow();
    const at = takers.findIndex((t) => t.windowId === chosen);
    if (at < 0) break;
    const command = queue.shift();
    const [taker] = takers.splice(at, 1);
    handedOut.set(command.id, { command, windowId: taker.windowId });
    taker.take(command);
  }
  if (queue.length && !retryTimer) {
    retryTimer = setTimeout(() => {
      retryTimer = null;
      deliver();
    }, SEEN_MS + 100);
    retryTimer.unref?.();
  }
};

/** The user used this window (it came to the front): commands go to it from now on. */
export const windowUsed = (windowId = '') => {
  if (goneWindows.has(String(windowId))) return;
  noteWindow(String(windowId), true);
  deliver();
};

/**
 * This window is gone (reloaded or closed): its waiting request takes nothing
 * more, and the next command goes to a window that is there. One it is still
 * carrying out stays its own, or it would be done twice.
 */
export const windowGone = (windowId = '') => {
  const id = String(windowId);
  if (!id) return;
  goneWindows.add(id);
  if (goneWindows.size > 200) goneWindows.delete(goneWindows.values().next().value);
  for (const entry of takers.filter((t) => t.windowId === id)) entry.take(null);
  for (let at = takers.length - 1; at >= 0; at -= 1) if (takers[at].windowId === id) takers.splice(at, 1);
  windows.delete(id);
  deliver();
};

/**
 * Sends a command to the window and waits for its answer.
 * `tool` names what to do; `args` are the AI app's arguments as given.
 */
export const callWindow = (tool, args = {}, { client = 'AI app', timeoutMs = CALL_MS } = {}) => {
  if (!windowOpen()) {
    return Promise.reject(
      err('The Dhvani window is not open, so nothing can be done inside it. Open the Dhvani app and try again.', 503, 'app_window_closed')
    );
  }
  const id = randomUUID();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      waiting.delete(id);
      handedOut.delete(id);
      reject(err('The Dhvani window did not answer in time. It may be busy; try again in a moment.', 504, 'app_window_timeout'));
    }, timeoutMs);
    waiting.set(id, { resolve, reject, timer });
    queue.push({ id, tool: String(tool), args: args && typeof args === 'object' ? args : {}, client: String(client).slice(0, 40), at: Date.now() });
    deliver();
  });
};

/**
 * The window asks for its next command; null when none came in `waitMs`.
 * A window takes one command at a time and answers it before asking again,
 * so a command it was handed and has not answered never reached it (the
 * request was dropped on the way): it goes back to the front of the line.
 */
export const nextCommand = (waitMs = WAIT_MS, onClose, windowId = '', { used = false } = {}) => {
  if (goneWindows.has(windowId)) return Promise.resolve(null);
  seenAt = Date.now();
  noteWindow(windowId, used, seenAt);
  if (windowId) {
    const lost = [...handedOut.values()].filter((h) => h.windowId === windowId && waiting.has(h.command.id));
    for (const h of lost.reverse()) {
      handedOut.delete(h.command.id);
      queue.unshift(h.command);
    }
  }
  return new Promise((resolve) => {
    let done = false;
    const take = (command) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      seenAt = Date.now();
      resolve(command);
    };
    const entry = { take, windowId };
    const leave = () => {
      const at = takers.indexOf(entry);
      if (at >= 0) takers.splice(at, 1);
    };
    const timer = setTimeout(() => {
      leave();
      take(null);
    }, Math.max(0, Math.min(waitMs, WAIT_MS)));
    takers.push(entry);
    // A request the window gave up on must not swallow a command.
    onClose?.(() => {
      leave();
      done = true;
      clearTimeout(timer);
    });
    deliver();
  });
};

/** The window's answer to a command. */
export const replyTo = (id, { ok, result, error } = {}) => {
  const entry = waiting.get(id);
  if (!entry) return false;
  // It is there, however long the command took: the AI app's next one may come before it asks again.
  const windowId = handedOut.get(id)?.windowId ?? '';
  seenAt = Date.now();
  if (windows.has(windowId)) noteWindow(windowId, false, seenAt);
  waiting.delete(id);
  handedOut.delete(id);
  clearTimeout(entry.timer);
  if (ok) entry.resolve(result ?? null);
  else entry.reject(err(String(error || 'The Dhvani window could not do that.'), 422, 'app_window_refused'));
  return true;
};

/**
 * A file on this computer the window is to open as a project: checked here
 * (it exists, it is audio or video), then readable by the window for a while
 * by token, never by path.
 */
/** Pictures a Video edit clip or the Media bin may take, besides video and audio. */
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp']);

/** 3D models a motion takes. */
const MODEL_EXTENSIONS = new Set(['.glb', '.gltf']);

export const offerMedia = (filePath, { images = false, models = false } = {}) => {
  if (typeof filePath !== 'string' || !filePath.trim()) throw err('Give the absolute path of a video or audio file.', 400, 'app_media_path');
  const file = path.resolve(filePath.trim());
  if (!path.isAbsolute(filePath.trim())) throw err(`Give an absolute path; got ${filePath}.`, 400, 'app_media_path');
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    throw err(`No file at ${file}.`, 404, 'app_media_missing');
  }
  if (!stat.isFile()) throw err(`${file} is not a file.`, 400, 'app_media_path');
  const ext = path.extname(file).toLowerCase();
  if (!MEDIA_EXTENSIONS.has(ext) && !(images && IMAGE_EXTENSIONS.has(ext)) && !(models && MODEL_EXTENSIONS.has(ext))) {
    throw err(`${path.basename(file)} is not a ${images ? 'video, audio or picture' : 'video or audio'} file Dhvani opens.`, 415, 'app_media_type');
  }
  const now = Date.now();
  for (const [token, entry] of media) if (now - entry.at > MEDIA_MS) media.delete(token);
  const token = randomUUID();
  media.set(token, { file, at: now });
  return { token, name: path.basename(file), size: stat.size, path: file };
};

export const mediaFile = (token) => {
  const entry = media.get(token);
  if (!entry || Date.now() - entry.at > MEDIA_MS) throw err('That file is no longer offered.', 404, 'app_media_gone');
  return entry.file;
};

const DHVANI_DIR = (sub) => path.join(os.homedir(), 'Documents', 'DHVANI', sub);

/** File kinds the window may hand back for an AI app, and where each goes when no folder is given. */
const SAVED_KINDS = { '.dhvani': 'Projects', '.srt': 'Subtitles', '.vtt': 'Subtitles', '.txt': 'Transcripts' };

/**
 * Where a file an AI app asked for goes (a .dhvani project, an .srt or .vtt, a .txt transcript):
 * the folder given (absolute, there already) or Documents\DHVANI\Projects
 * (Subtitles for subtitles), under a name no file there has yet — nothing is
 * ever written over.
 */
export const projectFileTarget = (folder, name, ext = '.dhvani') => {
  if (!SAVED_KINDS[ext]) throw err(`Dhvani does not save ${ext} files here.`, 400, 'app_kind');
  const given = typeof folder === 'string' && folder.trim() ? folder.trim() : '';
  if (given && !path.isAbsolute(given)) throw err(`Give an absolute folder; got ${given}.`, 400, 'app_folder');
  const dir = given ? path.resolve(given) : DHVANI_DIR(SAVED_KINDS[ext]);
  if (given) {
    let stat;
    try {
      stat = fs.statSync(dir);
    } catch {
      throw err(`No folder at ${dir}.`, 404, 'app_folder');
    }
    if (!stat.isDirectory()) throw err(`${dir} is not a folder.`, 400, 'app_folder');
  } else {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tail = new RegExp(`\\${ext}$`, 'i');
  const base = String(name || 'Project').replace(tail, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 120) || 'Project';
  for (let n = 1; n < 1000; n += 1) {
    const file = path.join(dir, `${base}${n === 1 ? '' : ` ${n}`}${ext}`);
    if (!fs.existsSync(file)) return file;
  }
  throw err('Too many files of that name in that folder.', 409, 'app_folder');
};

/** For tests. */
export const _reset = () => {
  for (const entry of waiting.values()) clearTimeout(entry.timer);
  queue.length = 0;
  takers.length = 0;
  handedOut.clear();
  waiting.clear();
  media.clear();
  windows.clear();
  goneWindows.clear();
  uses = 0;
  clearTimeout(retryTimer);
  retryTimer = null;
  seenAt = 0;
};

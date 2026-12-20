import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ApiError, badRequest } from '../errors.js';
import { LEGAL_NAME, TEMPLATE_FOLDERS, cleanTitle, extractVideoId, legalFileName } from '../lib/archiveNamer.js';

/**
 * Archive: the project's finished files written straight into its ILP archive
 * folder (root\<archive name>\Video Output\Output_<title>_<lang>.mp4 and so
 * on), named by server/lib/archiveNamer.js. The folder's template is made the
 * first time; a file already there is never written over unless the page says
 * so. Every write is logged where ILP Archive Namer keeps its history, so the
 * two apps see the same record. Writing to the disk is for the machine running
 * Dhvani only, and never for a page from another site.
 */
export const archiveRouter = Router();

const isLoopback = (req) => {
  const address = (req.socket?.remoteAddress || req.ip || '').replace(/^::ffff:/, '');
  return address === '127.0.0.1' || address === '::1' || address.startsWith('127.');
};
const localOnly = (req) => {
  if (!isLoopback(req)) throw new ApiError('Saving to the archive works only on the machine running Dhvani.', { status: 403, code: 'remote_archive_forbidden' });
  if (req.get('sec-fetch-site') === 'cross-site') throw new ApiError('Refused: the request came from another site.', { status: 403, code: 'cross_site' });
};

/** ILP Archive Namer's own folder: its history and its last destination. */
export const namerDir = () => path.join(process.env.LOCALAPPDATA || process.env.APPDATA || os.homedir(), 'ILP-Archive-Namer');
const historyFile = () => path.join(namerDir(), 'history.jsonl');

/** Append-only, one JSON object a line, as the Namer writes it. History is a help, never a reason to fail. */
const logHistory = async (entry) => {
  try {
    await fs.promises.mkdir(namerDir(), { recursive: true });
    const at = new Date();
    const stamp = new Date(at.getTime() - at.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
    await fs.promises.appendFile(historyFile(), `${JSON.stringify({ ...entry, app: 'dhvani', at: stamp })}\n`, 'utf8');
  } catch {
    /* not logged */
  }
};

const readHistory = async () => {
  try {
    const text = await fs.promises.readFile(historyFile(), 'utf8');
    return text
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
};

/**
 * The archive folder asked for: a full path whose last part is a legal
 * archive name. Throws a plain reason otherwise.
 */
export const checkTarget = (raw) => {
  const target = typeof raw === 'string' ? raw.trim() : '';
  if (!target) throw badRequest('Pick the folder the archive goes in first.');
  if (!path.isAbsolute(target)) throw badRequest('The archive folder needs a full path, like E:\\ILP_Archive.');
  const resolved = path.resolve(target);
  if (!LEGAL_NAME.test(path.basename(resolved))) throw badRequest('The archive folder name breaks the naming rules. Fix it in Archive first.');
  return resolved;
};

/** One of the template's folders ("Audio Output"...) and a legal file name in it. */
export const checkFile = (folder, name) => {
  if (!TEMPLATE_FOLDERS.includes(folder)) throw badRequest(`"${folder}" is not one of the archive's folders.`);
  if (!legalFileName(name)) throw badRequest(`"${name}" breaks the naming rules.`);
  return { folder, name };
};

/** Makes the archive folder and every folder of its template; those there are left alone. */
const makeTemplate = async (target) => {
  const made = [];
  for (const rel of ['', ...TEMPLATE_FOLDERS]) {
    const dir = rel ? path.join(target, rel) : target;
    if (fs.existsSync(dir)) continue;
    try {
      await fs.promises.mkdir(dir, { recursive: true });
      made.push(rel || '.');
    } catch (err) {
      throw badRequest(`Dhvani could not make ${dir}: ${err.code === 'EACCES' || err.code === 'EPERM' ? 'Windows does not allow writing there' : err.message}.`);
    }
  }
  return made;
};

/** Archive folders used since Dhvani started: Show in folder opens only inside these. */
const knownTargets = new Set();

/** GET /api/archive/defaults : the folder the Namer last put an archive in, to start from. */
archiveRouter.get(
  '/archive/defaults',
  asyncHandler(async (req, res) => {
    localOnly(req);
    let root = '';
    try {
      const settings = JSON.parse(await fs.promises.readFile(path.join(namerDir(), 'settings.json'), 'utf8'));
      if (typeof settings.last_dest === 'string') root = settings.last_dest;
    } catch {
      /* the Namer has not run here */
    }
    res.json({ root });
  })
);

/** POST /api/archive/lookup { link } : the video's code from a link and, for YouTube, its title. */
archiveRouter.post(
  '/archive/lookup',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const found = extractVideoId(req.body?.link);
    let title = '';
    if (found.platform === 'YT' && found.id) {
      // YouTube's oEmbed needs no key; asked from here so no proxy or CORS gets in the way.
      try {
        const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${found.id}`)}`;
        const answer = await fetch(url, { signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'DHVANI' } });
        if (answer.ok) title = cleanTitle(String((await answer.json())?.title || ''));
      } catch {
        /* offline: the title is typed instead */
      }
    }
    res.json({ ...found, title });
  })
);

/** POST /api/archive/status { target, files: [{ folder, name }] } : what is in the folder already, and whether this name was archived before. */
archiveRouter.post(
  '/archive/status',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const target = checkTarget(req.body?.target);
    knownTargets.add(target);
    const list = Array.isArray(req.body?.files) ? req.body.files.slice(0, 40) : [];
    const files = list.map((f) => {
      const file = path.join(target, String(f?.folder || ''), String(f?.name || ''));
      try {
        const st = fs.statSync(file);
        return { exists: st.isFile(), bytes: st.size, modified: st.mtimeMs };
      } catch {
        return { exists: false, bytes: 0, modified: null };
      }
    });
    const name = path.basename(target);
    const before = (await readHistory())
      .filter((e) => e.folder === name && typeof e.target === 'string' && path.resolve(e.target) !== target)
      .map((e) => ({ at: e.at, target: e.target }));
    res.json({ exists: fs.existsSync(target), files, before: before.slice(-3) });
  })
);

/** PUT /api/archive/file?target=&folder=&name=&replace=1 (the file as the body) : writes one file into the archive. */
archiveRouter.put(
  '/archive/file',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const target = checkTarget(req.query.target);
    const { folder, name } = checkFile(String(req.query.folder || ''), String(req.query.name || ''));
    const replace = req.query.replace === '1';
    const file = path.join(target, folder, name);
    if (!replace && fs.existsSync(file)) {
      req.resume();
      throw new ApiError(`${name} is already in ${folder}.`, { status: 409, code: 'archive_exists' });
    }
    const made = await makeTemplate(target);
    // Written beside it first, so a failed save never leaves half a file under the real name.
    const part = `${file}.part-${process.pid}-${Date.now()}`;
    try {
      await pipeline(req, fs.createWriteStream(part));
      await fs.promises.rename(part, file);
    } catch (err) {
      await fs.promises.rm(part, { force: true }).catch(() => {});
      throw badRequest(`Dhvani could not write ${name}: ${err.message}.`);
    }
    knownTargets.add(target);
    const bytes = fs.statSync(file).size;
    await logHistory({ action: made.length ? 'scaffold+save' : 'save', folder: path.basename(target), category: String(req.query.category || ''), target, file: path.join(folder, name), bytes, replaced: replace });
    res.json({ path: file, bytes, made });
  })
);

/** POST /api/archive/prepare { target, category } : makes the folder and its template now (Video edit's MP4 and DaVinci write into them themselves). */
archiveRouter.post(
  '/archive/prepare',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const target = checkTarget(req.body?.target);
    const made = await makeTemplate(target);
    knownTargets.add(target);
    if (made.length) await logHistory({ action: 'scaffold', folder: path.basename(target), category: String(req.body?.category || ''), target, created: made.length });
    res.json({ target, made });
  })
);

/** POST /api/archive/log { target, category, file, bytes } : records a file another export wrote into the archive. */
archiveRouter.post(
  '/archive/log',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const target = checkTarget(req.body?.target);
    await logHistory({ action: 'save', folder: path.basename(target), category: String(req.body?.category || ''), target, file: String(req.body?.file || ''), bytes: Number(req.body?.bytes) || 0 });
    res.json({ ok: true });
  })
);

/** POST /api/archive/reveal { path } : shows an archive folder or a file in it in Explorer or Finder. */
archiveRouter.post(
  '/archive/reveal',
  asyncHandler(async (req, res) => {
    localOnly(req);
    const asked = typeof req.body?.path === 'string' ? path.resolve(req.body.path) : '';
    const inside = [...knownTargets].some((t) => asked === t || asked.startsWith(t + path.sep));
    if (!asked || !inside || !fs.existsSync(asked)) throw badRequest('That is not there any more.');
    const isFile = fs.statSync(asked).isFile();
    if (process.platform === 'win32') execFile('explorer.exe', [isFile ? `/select,"${asked}"` : `"${asked}"`], { windowsVerbatimArguments: true }, () => {});
    else if (process.platform === 'darwin') execFile('open', isFile ? ['-R', asked] : [asked], () => {});
    else execFile('xdg-open', [isFile ? path.dirname(asked) : asked], () => {});
    res.json({ ok: true });
  })
);

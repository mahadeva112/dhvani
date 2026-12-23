import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { ApiError, badRequest } from '../errors.js';
import { logger } from '../logger.js';
import { diskSpace } from './diskSpace.js';
import { ffmpegBinary } from './media.js';
import { badLinkMessage, mediaLinkUrl, mediaTypeOf, parseMediaLink, safeFileName } from './mediaLink.js';
import { ensureYtDlp, refreshYtDlp, ytDlpBase } from './ytDlp.js';

/*
 * A dub started from a link (Mock A of docs/link-import-mocks.html,
 * 2026-12-23): what the link holds, then the file itself, downloaded to a
 * folder of its own until the page takes it. YouTube comes through yt-dlp;
 * Drive files shared with "Anyone with the link" come straight from Drive, as
 * they were uploaded. A download that is cut short keeps what it has and goes
 * on from there.
 */

const ROOT = path.join(os.tmpdir(), 'dhvani-links');
const failed = (message, code, status = 422) => new ApiError(message, { status, code });

/* ── YouTube ─────────────────────────────────────────────────────────────── */

const sizeOf = (f) => f?.filesize || f?.filesize_approx || 0;
const isPicture = (f) => f.vcodec && f.vcodec !== 'none' && f.height > 0;
const isSound = (f) => (!f.vcodec || f.vcodec === 'none') && f.acodec && f.acodec !== 'none';
const plainHttp = (f) => /^https?$/.test(f.protocol || '');

/** The original sound: never an auto-dub in another language, nor a compressed (DRC) or surround copy when there is a plain one. */
export const pickSound = (formats) => {
  const score = (f) =>
    (f.language_preference ?? -1) * 1000 +
    (plainHttp(f) ? 200 : 0) +
    (/-drc$/.test(f.format_id) || /\bDRC\b/.test(f.format_note || '') ? 0 : 100) +
    ((f.audio_channels || 2) <= 2 ? 50 : 0) +
    (f.ext === 'm4a' ? 20 : 0) +
    Math.min(19, (f.abr || 0) / 10);
  return formats.filter(isSound).sort((a, b) => score(b) - score(a))[0] ?? null;
};

/** The picture's size as people say it: the short side, so a 1080 × 1920 short is 1080p. */
const lines = (f) => Math.min(f.height, f.width || f.height);
const TIERS = [2160, 1440, 1080, 720, 480, 360];
const tierOf = (n) => TIERS.find((t) => n >= t * 0.92) ?? 360;

/**
 * The sizes offered for a video, biggest first, each with its yt-dlp formats
 * and its bytes: 4K, 1080p and 720p where there are such (else the biggest
 * there is), and the sound alone. H.264 up to 1080p, which plays everywhere.
 */
export const youtubeChoices = (formats = []) => {
  const sound = pickSound(formats);
  const best = new Map();
  const score = (f) =>
    (plainHttp(f) ? 1000 : 0) + (/^avc1/.test(f.vcodec) ? 400 : f.ext === 'mp4' ? 200 : 0) + (sound || isMuxed(f) ? 100 : 0) + (f.fps || 0) / 10;
  const isMuxed = (f) => f.acodec && f.acodec !== 'none';
  for (const f of formats.filter(isPicture)) {
    if (!sound && !isMuxed(f)) continue;
    const tier = tierOf(lines(f));
    const now = best.get(tier);
    if (!now || score(f) > score(now)) best.set(tier, f);
  }
  const have = [...best.keys()].sort((a, b) => b - a);
  const offered = have.filter((t) => [2160, 1080, 720].includes(t) || t === have[0]);
  const choices = offered.map((tier) => {
    const f = best.get(tier);
    const withSound = !isMuxed(f) && sound;
    return {
      id: String(tier),
      label: tier === 2160 ? '4K' : `${tier}p`,
      format: withSound ? `${f.format_id}+${sound.format_id}` : f.format_id,
      bytes: sizeOf(f) + (withSound ? sizeOf(sound) : 0),
      ext: 'mp4',
    };
  });
  if (sound) choices.push({ id: 'sound', label: 'Sound only', format: sound.format_id, bytes: sizeOf(sound), ext: mediaTypeOf(`x.${sound.ext}`) ? sound.ext : 'm4a' });
  return choices;
};

const NETWORK = /getaddrinfo|timed out|timeout|connection|network|unreachable|resolve host|ENOTFOUND|ECONN|EAI_AGAIN|fetch failed|IncompleteRead|terminated|SSL/i;

/** yt-dlp's error as one a person can act on: { message, code }; `code` "unknown" may be an old yt-dlp's fault. */
export const youtubeError = (text) => {
  const line = String(text).split(/\r?\n/).filter((l) => /ERROR/.test(l)).pop() || '';
  const said = line.replace(/^.*?ERROR:\s*(\[[^\]]+\]\s*[\w-]+:\s*)?/, '').trim();
  if (/private video/i.test(said)) return { code: 'private', message: 'This video is private on YouTube. Ask its owner for the file, then drop it here.' };
  if (/confirm your age|age-restricted/i.test(said)) return { code: 'age', message: 'YouTube shows this video only to signed-in adults, so it cannot be downloaded. Drop the file here instead.' };
  if (/members-only|join this channel/i.test(said)) return { code: 'members', message: 'Only this channel’s members can see this video. Drop the file here instead.' };
  if (/not a bot|HTTP Error 429/i.test(said)) return { code: 'busy', message: 'YouTube is refusing downloads from this internet connection for now. Try again later, or drop the file here.' };
  if (/premieres|live event will begin/i.test(said)) return { code: 'soon', message: 'This video has not started yet. It can be downloaded once it is out.' };
  if (/not available in your country|geo/i.test(said)) return { code: 'country', message: 'YouTube does not show this video in this country.' };
  if (/unavailable|removed|terminated|does not exist/i.test(said)) return { code: 'gone', message: 'YouTube has no such video. It may have been removed, or the link is cut short.' };
  if (NETWORK.test(said)) return { code: 'network', message: 'The internet connection dropped.' };
  return { code: 'unknown', message: said ? `YouTube could not be read: ${said.slice(0, 200)}` : 'YouTube could not be read.' };
};

const childEnv = () => (process.versions.electron ? { ...process.env, ELECTRON_RUN_AS_NODE: '1' } : process.env);

const runInfo = (bin, url) =>
  new Promise((resolve, reject) => {
    const child = spawn(bin, [...ytDlpBase(), '--no-playlist', '--socket-timeout', '15', '--retries', '2', '-J', '--', url], { windowsHide: true, env: childEnv(), timeout: 90000 });
    const out = [];
    let err = '';
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => (err = (err + d).slice(-4000)));
    child.on('error', (e) => reject(Object.assign(new Error(e.message), { said: { code: 'unknown', message: 'The part that reads YouTube could not start.' } })));
    child.on('close', (code) => {
      try {
        if (code === 0) return resolve(JSON.parse(Buffer.concat(out).toString('utf8')));
      } catch {
        /* told as an error below */
      }
      const said = youtubeError(err);
      reject(Object.assign(new Error(said.message), { said }));
    });
  });

/** A small picture as a data URL, so the page asks no other site for it. Null when there is none. */
const pictureOf = async (url) => {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !/^image\/(jpeg|png|webp)/.test(type)) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    return bytes.length > 0 && bytes.length < 1_500_000 ? `data:${type.split(';')[0]};base64,${bytes.toString('base64')}` : null;
  } catch {
    return null;
  }
};

const youtubeInfo = async (link) => {
  const url = mediaLinkUrl(link);
  const thumb = pictureOf(`https://i.ytimg.com/vi/${link.id}/mqdefault.jpg`);
  let info;
  try {
    info = await runInfo(await ensureYtDlp(), url);
  } catch (err) {
    if (!err.said) throw err;
    // An old copy is the usual reason for an error nobody knows: get the newest and ask once more.
    if (err.said.code !== 'unknown' || !(await refreshYtDlp())) throw failed(err.said.message, err.said.code);
    info = await runInfo(await ensureYtDlp(), url).catch((again) => {
      throw failed(again.said?.message || again.message, again.said?.code || 'unknown');
    });
  }
  if (info.is_live || info.live_status === 'is_live') throw failed('This is live now. It can be downloaded once it ends.', 'live');
  const choices = youtubeChoices(info.formats);
  if (!choices.length) throw failed('YouTube gives no file for this video. Drop the file here instead.', 'no_format');
  return { kind: 'youtube', title: info.title || link.id, by: info.channel || info.uploader || 'YouTube', seconds: info.duration || 0, thumb: await thumb, choices };
};

/* ── Drive ───────────────────────────────────────────────────────────────── */

const driveFileUrl = ({ id, key }) =>
  `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t${key ? `&resourcekey=${key}` : ''}`;

/** The file's name in Drive's answer. */
export const nameInHeader = (header) => {
  const wide = /filename\*=UTF-8''([^;]+)/i.exec(header || '')?.[1];
  if (wide) {
    try {
      return decodeURIComponent(wide);
    } catch {
      /* the plain name below */
    }
  }
  const plain = /filename="((?:[^"\\]|\\.)*)"/i.exec(header || '')?.[1]?.replace(/\\(.)/g, '$1') || '';
  // Header bytes come as Latin-1; a name in Bangla or Hindi is UTF-8 inside them.
  const utf8 = Buffer.from(plain, 'latin1').toString('utf8');
  return utf8.includes('\ufffd') ? plain : utf8;
};

const driveRefusal = (status, page) => {
  if (/quota exceeded|too many users/i.test(page)) return failed('Drive has stopped downloads of this file for now: too many people opened it. It can take up to 24 hours.', 'quota');
  if (status === 404) return failed('Drive has no such file. It may have been deleted, or the link is cut short.', 'gone');
  return failed('Only some people can open this in Drive.', 'no_access', 403);
};

const askDrive = async (link, from, signal) => {
  let res;
  try {
    res = await fetch(driveFileUrl(link), { headers: { Range: from }, signal });
  } catch (err) {
    throw failed('Google Drive could not be reached. Check the internet connection.', 'network', 502);
  }
  // A file comes as an attachment; a page is Drive saying why not (a sign-in, a limit).
  if (!res.ok || !res.headers.get('content-disposition')) {
    const page = await res.text().catch(() => '');
    throw driveRefusal(res.status, page.slice(0, 20000));
  }
  return res;
};

const driveInfo = async (link) => {
  const thumb = pictureOf(`https://drive.google.com/thumbnail?id=${link.id}&sz=w480${link.key ? `&resourcekey=${link.key}` : ''}`);
  const res = await askDrive(link, 'bytes=0-0', AbortSignal.timeout(20000));
  await res.body?.cancel().catch(() => {});
  const name = nameInHeader(res.headers.get('content-disposition'));
  const bytes = Number(/\/(\d+)$/.exec(res.headers.get('content-range') || '')?.[1] || res.headers.get('content-length') || 0);
  const type = res.headers.get('content-type') || '';
  if (!mediaTypeOf(name) && !/^(video|audio)\//.test(type)) throw failed(`${name || 'This file'} is not audio or video.`, 'not_media');
  return { kind: 'drive', title: name || 'Drive file', by: 'Google Drive', seconds: 0, thumb: await thumb, choices: [{ id: 'original', label: 'Original file', format: '', bytes, ext: '' }] };
};

const unescapeHtml = (s) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

/** A shared folder's page read: its name, its audio and video files and its folders, each with a link of its own. */
export const readFolderPage = (html) => {
  const title = unescapeHtml(/<title>([^<]*)<\/title>/i.exec(html)?.[1] || 'Drive folder').trim();
  const files = [];
  let others = 0;
  for (const block of html.split(/<div class="flip-entry"/).slice(1)) {
    const href = unescapeHtml(/<a href="([^"]+)"/.exec(block)?.[1] || '');
    const name = unescapeHtml(/class="flip-entry-title">([^<]*)</.exec(block)?.[1] || '').trim();
    const link = parseMediaLink(href);
    const folder = link?.kind === 'folder';
    if (!link || !name || !(folder || mediaTypeOf(name) || /\/type\/(video|audio)\//.test(block))) {
      others += 1;
      continue;
    }
    files.push({ name, folder, link: mediaLinkUrl(link) });
  }
  files.sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  return { title, files, others };
};

const folderInfo = async (link) => {
  let res;
  try {
    res = await fetch(`https://drive.google.com/embeddedfolderview?id=${link.id}${link.key ? `&resourcekey=${link.key}` : ''}`, { signal: AbortSignal.timeout(20000) });
  } catch {
    throw failed('Google Drive could not be reached. Check the internet connection.', 'network', 502);
  }
  const html = await res.text();
  if (res.status === 404) throw failed('Drive has no such folder, or it is not shared with a link.', 'no_access', 403);
  if (!res.ok || !/flip-(entry|list)/.test(html)) throw driveRefusal(res.status, html);
  return { kind: 'folder', by: 'Google Drive', ...readFolderPage(html) };
};

/** What a link holds: a video with its sizes, or a folder's files. */
export const readLink = async (raw) => {
  const link = parseMediaLink(raw);
  if (!link) throw badRequest(badLinkMessage(raw), { code: 'bad_link' });
  if (link.kind === 'youtube') return youtubeInfo(link);
  return link.kind === 'folder' ? folderInfo(link) : driveInfo(link);
};

/* ── Downloads ───────────────────────────────────────────────────────────── */

const jobs = new Map();
/** A download nobody has asked about for this long was left by a closed page. */
const LEFT_MS = 10 * 60 * 1000;

const got = (job) => Object.values(job.parts).reduce((sum, n) => sum + n, 0);

const stopWork = (job) => {
  job.run += 1;
  job.abort?.abort();
  if (job.child?.pid) {
    // yt-dlp's Windows program is two processes: the one started and the one that works.
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(job.child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
    else job.child.kill();
  }
  job.child = null;
};

const removeFolder = (dir, tries = 6) =>
  fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {
    // Windows holds a file a moment after its program ends.
    if (tries > 0) setTimeout(() => void removeFolder(dir, tries - 1), 1000).unref();
  });

const cutShort = (job, message, code) => {
  job.state = 'stopped';
  job.error = message;
  job.errorCode = code;
  logger.warn(`link download stopped: ${message}`);
};

/** One line of yt-dlp's progress: "DHV|<format>|<bytes>|<total>". */
export const readProgressLine = (line) => {
  const m = /DHV\|([\w-]+)\|(\d+)(?:\.\d+)?\|(\d+)?/.exec(line);
  return m ? { part: m[1], bytes: Number(m[2]), total: m[3] ? Number(m[3]) : 0 } : null;
};

const runYoutube = async (job, run) => {
  const [bin, ffmpeg] = [await ensureYtDlp(), await ffmpegBinary()];
  if (job.run !== run) return;
  const args = [
    ...ytDlpBase(),
    '--no-playlist', '--newline', '--continue', '--no-mtime',
    '--socket-timeout', '20', '--retries', '4', '--fragment-retries', '4',
    '--progress-template', 'download:DHV|%(info.format_id)s|%(progress.downloaded_bytes)s|%(progress.total_bytes,progress.total_bytes_estimate)s',
    '-f', job.format,
    ...(job.format.includes('+') ? ['--merge-output-format', 'mp4'] : []),
    ...(ffmpeg && ffmpeg !== 'ffmpeg' ? ['--ffmpeg-location', ffmpeg] : []),
    '-o', path.join(job.dir, 'media.%(ext)s'),
    '--', mediaLinkUrl(job.link),
  ];
  const child = spawn(bin, args, { windowsHide: true, env: childEnv() });
  job.child = child;
  let tail = '';
  let rest = '';
  const onText = (chunk) => {
    tail = (tail + chunk).slice(-4000);
    const rows = (rest + chunk).split(/\r?\n/);
    rest = rows.pop();
    for (const row of rows) {
      const p = readProgressLine(row);
      if (p) {
        job.parts[p.part] = Math.max(job.parts[p.part] || 0, p.bytes);
        // The time left is counted from the first bytes, not from finding the video.
        if (!job.since.moving) job.since = { at: Date.now(), got: got(job), moving: true };
      }
      if (/^\[Merger\]/.test(row)) job.joining = true;
    }
  };
  child.stdout.on('data', onText);
  child.stderr.on('data', onText);
  child.on('error', () => job.run === run && cutShort(job, 'The part that reads YouTube could not start.', 'unknown'));
  child.on('close', async (code) => {
    if (job.run !== run || job.state !== 'running') return;
    job.child = null;
    const files = await fs.promises.readdir(job.dir).catch(() => []);
    // Whole files only: "media.f299.mp4" is one half before the two are joined, ".part" one cut short.
    const file = files.find((f) => /^media\.\w+$/.test(f) && f !== 'media.part');
    if (code === 0 && file) return finish(job, path.join(job.dir, file));
    // No error of its own: the program was ended from outside.
    const said = /ERROR/.test(tail) ? youtubeError(tail) : { message: 'The download stopped.', code: 'unknown' };
    cutShort(job, said.message, said.code);
  });
};

const STALL_MS = 30000;
const runDrive = async (job, run) => {
  const file = path.join(job.dir, 'media.part');
  let tries = 0;
  while (job.run === run) {
    const have = (await fs.promises.stat(file).catch(() => null))?.size ?? 0;
    job.parts = { file: have };
    if (job.bytes && have >= job.bytes) return finish(job, file);
    const abort = new AbortController();
    job.abort = abort;
    let stall = setTimeout(() => abort.abort(), STALL_MS);
    try {
      const res = await askDrive(job.link, `bytes=${have}-`, abort.signal);
      // An answer from the start again (no Range): what was there is written over.
      const from = res.status === 206 ? have : 0;
      const total = Number(/\/(\d+)$/.exec(res.headers.get('content-range') || '')?.[1] || 0);
      if (total) job.bytes = total;
      job.parts.file = from;
      // Each piece is on the disk before the next is taken, so a cut loses nothing and no late write lands after the next try has begun.
      const out = await fs.promises.open(file, from ? 'a' : 'w');
      try {
        for await (const chunk of res.body) {
          clearTimeout(stall);
          stall = setTimeout(() => abort.abort(), STALL_MS);
          await out.writeFile(chunk);
          job.parts.file += chunk.length;
          tries = 0;
          if (job.run !== run) return;
        }
      } finally {
        await out.close();
      }
      if (job.run !== run) return;
      if (!job.bytes || job.parts.file >= job.bytes) return finish(job, file);
      throw new Error('The connection closed early');
    } catch (err) {
      if (job.run !== run) return;
      if (err instanceof ApiError && err.code !== 'network') return cutShort(job, err.message, err.code);
      if (err?.code === 'ENOSPC') return cutShort(job, 'The disk is full.', 'disk_full');
      if (++tries > 3) return cutShort(job, 'The internet connection dropped.', 'network');
      await new Promise((r) => setTimeout(r, 1500 * tries));
    } finally {
      clearTimeout(stall);
    }
  }
};

const finish = async (job, file) => {
  const size = (await fs.promises.stat(file).catch(() => null))?.size ?? 0;
  job.file = file;
  job.size = size;
  if (!mediaTypeOf(job.name)) job.name = safeFileName(job.name, path.extname(file).slice(1) || 'mp4');
  job.state = 'done';
  logger.info(`link download done: ${Math.round(size / 1e6)} MB`);
};

const run = (job) => {
  job.state = 'running';
  job.error = null;
  job.errorCode = null;
  job.joining = false;
  job.since = { at: Date.now(), got: got(job) };
  const mine = ++job.run;
  (job.link.kind === 'youtube' ? runYoutube : runDrive)(job, mine).catch((err) => {
    if (job.run === mine) cutShort(job, err?.message || 'The download stopped.', err?.code || 'unknown');
  });
};

/** Drops downloads whose page is gone. */
const sweepLeft = () => {
  for (const [id, job] of jobs) if (Date.now() - job.seen > LEFT_MS) void dropDownload(id);
};

/** Starts bringing a link's file in; the answer is the download's id. */
export const startDownload = async ({ url, format = '', bytes = 0, title = '', ext = '' }) => {
  const link = parseMediaLink(url);
  if (!link || link.kind === 'folder') throw badRequest(badLinkMessage(url), { code: 'bad_link' });
  // Only what readLink offers: format numbers, never an option for yt-dlp.
  if (link.kind === 'youtube' && !/^\w[\w-]*(\+\w[\w-]*)?$/.test(format)) throw badRequest('Pick a quality first.');
  if (ext && !mediaTypeOf(`x.${ext}`)) throw badRequest('Not an audio or video file.');
  sweepLeft();
  await fs.promises.mkdir(ROOT, { recursive: true });
  const size = Number(bytes) > 0 ? Number(bytes) : 0;
  const disk = await diskSpace(ROOT);
  // The download, then the project's own copy of it.
  if (disk && size && disk.freeBytes < size * 2 + 500e6)
    throw failed(`Not enough room on ${disk.drive}: this needs about ${((size * 2 + 500e6) / 1e9).toFixed(1)} GB, and ${(disk.freeBytes / 1e9).toFixed(1)} GB is free.`, 'disk_full', 507);
  const id = randomUUID();
  const dir = path.join(ROOT, id);
  await fs.promises.mkdir(dir);
  const job = { id, link, format, dir, bytes: size, name: safeFileName(title, ext), parts: {}, run: 0, seen: Date.now(), file: null, size: 0, child: null, abort: null };
  jobs.set(id, job);
  run(job);
  return id;
};

const jobOf = (id) => {
  const job = jobs.get(String(id));
  if (!job) throw failed('That download is gone. Start it again.', 'download_gone', 404);
  job.seen = Date.now();
  return job;
};

/** How far a download is. */
export const downloadState = (id) => {
  const job = jobOf(id);
  const have = job.state === 'done' ? job.size : got(job);
  const seconds = (Date.now() - job.since.at) / 1000;
  const rate = seconds > 2 ? (have - job.since.got) / seconds : 0;
  const left = job.state === 'running' && rate > 0 && job.bytes > have ? Math.ceil((job.bytes - have) / rate) : null;
  return { state: job.state, joining: Boolean(job.joining), got: have, total: Math.max(job.bytes, have), left, error: job.error, code: job.errorCode, name: job.name };
};

export const resumeDownload = (id) => {
  const job = jobOf(id);
  if (job.state === 'stopped') run(job);
};

/** The finished file: { file, name, type }. */
export const downloadedFile = (id) => {
  const job = jobOf(id);
  if (job.state !== 'done') throw failed('The file is not ready yet.', 'download_not_ready', 409);
  return { file: job.file, type: mediaTypeOf(job.name) || 'application/octet-stream' };
};

/** Stops a download, if it still runs, and deletes what it brought. */
export const dropDownload = async (id) => {
  const job = jobs.get(String(id));
  if (!job) return;
  jobs.delete(String(id));
  job.state = 'cancelled';
  stopWork(job);
  await removeFolder(job.dir);
};

/** At start: folders left by an app that quit mid-download. */
export const sweepDownloads = async () => {
  const names = await fs.promises.readdir(ROOT).catch(() => []);
  for (const name of names) {
    if (jobs.has(name)) continue;
    const dir = path.join(ROOT, name);
    const stat = await fs.promises.stat(dir).catch(() => null);
    // Another copy of the app may be at work: only what is a day old goes.
    if (stat && Date.now() - stat.mtimeMs > 24 * 3600 * 1000) await removeFolder(dir);
  }
};

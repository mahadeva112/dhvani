/**
 * The user's own end slides (services/endSlide.ts says how one goes on a
 * video): each a name, a dub language and its pictures or short videos, one
 * for each shape of video. `lengths`: the seconds every slide on a reel
 * (`tall`) or a wide video has; without one it is as long as the original's.
 * Given once, they are on this computer for every project, for AI apps and for
 * Dub many.
 *
 * Until `openEndSlides` names the file nothing is kept, so tests never see
 * the user's.
 */

import fs from 'node:fs';
import path from 'node:path';
import { logger } from '../logger.js';
import { SLIDE_SHAPES } from './endSlidePlan.js';
import { isKeptFile, keptFiles } from './keptFiles.js';

const MAX_SETS = 200;

let file = null;
let cache = { mtime: null, data: null };
export const openEndSlides = (target) => {
  file = target;
  cache = { mtime: null, data: null };
};
/** Beside end-slides.json. */
const files = keptFiles(() => file && path.join(path.dirname(file), 'end-slides'));
export const slidePath = (id) => files.path(id);
/** Keeps a slide's picture or video; null when it is not a kind that can be one. */
export const keepSlide = (name, data) => files.keep(name, data);

const text = (value, max) => (typeof value === 'string' ? value.normalize('NFC').trim().slice(0, max) : '');
const number = (value, low, high) => (Number.isFinite(Number(value)) && Number(value) >= low && Number(value) <= high ? Number(value) : null);
const empty = () => ({ rev: 0, on: true, sets: [], picked: {}, lengths: {} });

const cleanFile = (raw) => {
  if (!isKeptFile(raw?.file)) return null;
  const w = number(raw.w, 1, 20000);
  const h = number(raw.h, 1, 20000);
  const kind = raw.kind === 'video' ? 'video' : 'image';
  const duration = kind === 'video' ? number(raw.duration, 0.1, 600) : null;
  if (!w || !h || (kind === 'video' && !duration)) return null;
  const data = typeof raw.data === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(raw.data) && raw.data.length < 400_000 ? raw.data : '';
  return { file: raw.file, name: text(raw.name, 200) || 'End slide', kind, w, h, ...(duration && { duration }), data };
};
const cleanSet = (raw) => {
  const id = text(raw?.id, 80);
  const name = text(raw?.name, 60);
  const language = text(raw?.language, 40);
  if (!id || !name || !language) return null;
  const made = {};
  for (const shape of SLIDE_SHAPES) {
    const one = cleanFile(raw.files?.[shape]);
    if (one) made[shape] = one;
  }
  return Object.keys(made).length ? { id, name, language, files: made } : null;
};
export const cleanEndSlides = (raw) => {
  const sets = (Array.isArray(raw?.sets) ? raw.sets : []).map(cleanSet).filter(Boolean).filter((s, i, all) => all.findIndex((x) => x.id === s.id) === i).slice(0, MAX_SETS);
  const picked = {};
  for (const [language, id] of Object.entries(raw?.picked && typeof raw.picked === 'object' ? raw.picked : {})) if (sets.some((s) => s.id === id && s.language === language)) picked[language] = id;
  const lengths = {};
  for (const kind of ['tall', 'wide']) {
    const seconds = typeof raw?.lengths?.[kind] === 'number' ? number(raw.lengths[kind], 1, 60) : null;
    if (seconds !== null) lengths[kind] = Math.round(seconds * 100) / 100;
  }
  return { rev: Math.max(0, Math.floor(Number(raw?.rev) || 0)), on: raw?.on !== false, sets, picked, lengths };
};

/** The slides as they are now; another Dhvani on this computer may have written them, so the file's time is checked. */
export const readEndSlides = () => {
  if (!file) return empty();
  let mtime;
  try {
    mtime = fs.statSync(file).mtimeMs;
  } catch {
    return empty();
  }
  if (cache.data && cache.mtime === mtime) return cache.data;
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || !Array.isArray(data.sets)) throw new Error('not an end slides file');
    cache = { mtime, data: cleanEndSlides(data) };
    return cache.data;
  } catch (err) {
    // Put aside, never written over: they are the user's own.
    const aside = `${file}.broken-${Date.now()}`;
    logger.warn(`The end slides could not be read (${err?.message || err}); the file is kept as ${path.basename(aside)}.`);
    try {
      fs.renameSync(file, aside);
    } catch {
      // Still there: the next read says so again.
    }
    return empty();
  }
};

const filesOf = (data) => new Set(data.sets.flatMap((s) => Object.values(s.files).map((f) => f.file)));

/** Keeps `next`, made of the slides at `rev`. Null when they were changed since: the caller reads them again and makes its change on those. */
export const writeEndSlides = (next, rev) => {
  const was = readEndSlides();
  if (was.rev !== rev) return null;
  const data = { ...cleanEndSlides(next), rev: rev + 1 };
  if (!file) return data;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Written aside and renamed, so a stop halfway never leaves half a file.
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(data));
  fs.renameSync(temporary, file);
  cache = { mtime: null, data: null };
  // One no slide has any more goes; a video it was put on has its own copy.
  files.drop(filesOf(was), filesOf(data));
  return data;
};

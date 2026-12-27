/**
 * Effects made in Dhvani by AI apps (services/comp/made.ts says what is in one
 * and what its code may do), kept under their names beside formats.json, so
 * every project and every AI app has the same ones.
 *
 * Until `openEffects` names the file nothing is kept, so tests never see the
 * user's.
 */

import fs from 'node:fs';
import path from 'node:path';
import { logger } from '../logger.js';

const MAX_EFFECTS = 300;
/** One effect, its code and settings in it. */
const MAX_SIZE = 40_000;

let file = null;
let cache = { mtime: null, data: null };

export const openEffects = (target) => {
  file = target;
  cache = { mtime: null, data: null };
};

const text = (value, max) => (typeof value === 'string' ? value.normalize('NFC').trim().slice(0, max) : '');
const empty = () => ({ rev: 0, effects: [] });

/** Only what keeps the file whole: the page checks each effect as it reads it (cleanMade), and runs none that fails. */
const cleanOne = (raw) => {
  const id = text(raw?.id, 80);
  const name = text(raw?.name, 60);
  if (!id || !name || typeof raw.code !== 'string' || !raw.code.trim() || JSON.stringify(raw).length > MAX_SIZE) return null;
  return { id, name, about: text(raw.about, 200), at: Number(raw.at) || 0, code: raw.code, settings: raw.settings && typeof raw.settings === 'object' && !Array.isArray(raw.settings) ? raw.settings : {} };
};
const cleanAll = (raw) => ({
  rev: Math.max(0, Math.floor(Number(raw?.rev) || 0)),
  effects: (Array.isArray(raw?.effects) ? raw.effects : []).map(cleanOne).filter(Boolean).filter((e, i, all) => all.findIndex((x) => x.id === e.id) === i).slice(0, MAX_EFFECTS),
});

/** The effects as they are now; another Dhvani on this computer may have written them, so the file's time is checked. */
export const readEffects = () => {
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
    if (!data || !Array.isArray(data.effects)) throw new Error('not an effects file');
    cache = { mtime, data: cleanAll(data) };
    return cache.data;
  } catch (err) {
    // Put aside, never written over: they are the user's own.
    const aside = `${file}.broken-${Date.now()}`;
    logger.warn(`The made effects could not be read (${err?.message || err}); the file is kept as ${path.basename(aside)}.`);
    try {
      fs.renameSync(file, aside);
    } catch {
      // Still there: the next read says so again.
    }
    return empty();
  }
};

/** Keeps `next`, made of the effects at `rev`. Null when they were changed since: the caller reads them again and makes its change on those. */
export const writeEffects = (next, rev) => {
  if (readEffects().rev !== rev) return null;
  const data = { ...cleanAll(next), rev: rev + 1 };
  if (!file) return data;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Written aside and renamed, so a stop halfway never leaves half a file.
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(data));
  fs.renameSync(temporary, file);
  cache = { mtime: null, data: null };
  return data;
};

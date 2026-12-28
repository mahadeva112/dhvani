/**
 * My animations: the motions the user, or an AI app for them, kept to use
 * again (services/motionStore.ts), one file each in the folder my-motions
 * beside formats.json. A file each, so keeping one never touches the others,
 * and two windows never write over each other's.
 *
 * Until `openMotions` names the folder nothing is kept, so tests never see the
 * user's.
 */

import fs from 'node:fs';
import path from 'node:path';
import { logger } from '../logger.js';

const MAX_MOTIONS = 500;
/** One motion, its pictures in it. */
export const MAX_MOTION_SIZE = 24_000_000;

let folder = null;
/** What was read, by file name, for as long as the file is the same. */
let cache = new Map();

export const openMotions = (target) => {
  folder = target;
  cache = new Map();
};

const text = (value, max) => (typeof value === 'string' ? value.normalize('NFC').trim().slice(0, max) : '');
const isId = (id) => typeof id === 'string' && /^[a-z0-9-]{1,64}$/i.test(id);

/** Only what keeps the file whole: the page checks the comp as it reads it (normalizeComp). */
const cleanOne = (raw) => {
  const name = text(raw?.name, 60);
  if (!isId(raw?.id) || !name || !raw.comp || !Array.isArray(raw.comp.layers)) return null;
  return { id: raw.id, name, about: text(raw.about, 200), at: Number(raw.at) || 0, comp: raw.comp };
};

/** Every motion kept, the newest first. One that cannot be read is left where it is and passed over. */
export const readMotions = () => {
  if (!folder) return [];
  let names;
  try {
    names = fs.readdirSync(folder).filter((n) => n.endsWith('.json'));
  } catch {
    return [];
  }
  const seen = new Map();
  const all = names.flatMap((name) => {
    try {
      const { mtimeMs, size } = fs.statSync(path.join(folder, name));
      const had = cache.get(name);
      const one = had?.mtimeMs === mtimeMs && had.size === size ? had.one : cleanOne(JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8')));
      if (!one && !had) logger.warn(`My animations: ${name} is not one, it is passed over.`);
      seen.set(name, { mtimeMs, size, one });
      return one ? [one] : [];
    } catch (err) {
      logger.warn(`My animations: ${name} could not be read (${err?.message || err}); it is left as it is.`);
      return [];
    }
  });
  cache = seen;
  return all.sort((a, b) => b.at - a.at);
};

/** Keeps one, in the place of the one with its id. Returns it as kept, or the reason it was not. */
export const writeMotion = (raw) => {
  const one = cleanOne({ ...raw, at: Date.now() });
  if (!one) return { wrong: 'This is not an animation: it needs a name and layers.' };
  const json = JSON.stringify(one);
  if (json.length > MAX_MOTION_SIZE) return { wrong: 'This animation is too big to keep: its pictures or clips take more than 24 MB. Save it as a template instead.' };
  if (!folder) return { one };
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `${one.id}.json`);
  if (!fs.existsSync(file) && readMotions().length >= MAX_MOTIONS) return { wrong: `My animations holds ${MAX_MOTIONS}: delete some first.` };
  // Written aside and renamed, so a stop halfway never leaves half a file.
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, json);
  fs.renameSync(temporary, file);
  return { one };
};

/** Takes one away; whether it was there. */
export const deleteMotion = (id) => {
  if (!folder || !isId(id)) return false;
  try {
    fs.unlinkSync(path.join(folder, `${id}.json`));
    return true;
  } catch (err) {
    if (err?.code === 'ENOENT') return false;
    throw err;
  }
};

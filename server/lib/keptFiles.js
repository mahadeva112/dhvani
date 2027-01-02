import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const KEPT = /^[0-9a-f]{40}\.(png|jpg|webp|mp4|mov|webm)$/;
export const isKeptFile = (id) => KEPT.test(id ?? '');

/**
 * Pictures and short videos kept in a folder (a format's end card, the end
 * slides), each named by what is in it: one two things use is there once.
 * `folder()` is null until the caller has a place for them.
 */
export const keptFiles = (folder) => ({
  /** Where the file is; null when it is not there, or is no such name. */
  path(id) {
    const dir = folder();
    if (!dir || !isKeptFile(id)) return null;
    const target = path.join(dir, id);
    return fs.existsSync(target) ? target : null;
  },
  /** Keeps a file and gives its name here; null when it is not a picture or video of these kinds. */
  keep(name, data) {
    const dir = folder();
    const id = `${crypto.createHash('sha1').update(data).digest('hex')}${path.extname(String(name)).toLowerCase().replace('.jpeg', '.jpg').replace('.m4v', '.mp4')}`;
    if (!dir || !data.length || !isKeptFile(id)) return null;
    const target = path.join(dir, id);
    if (fs.existsSync(target)) return id;
    fs.mkdirSync(dir, { recursive: true });
    const temporary = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, data);
    fs.renameSync(temporary, target);
    return id;
  },
  /** Those in `was` that `now` has no more go. */
  drop(was, now) {
    const dir = folder();
    if (dir) for (const id of was) if (!now.has(id)) fs.rmSync(path.join(dir, id), { force: true });
  },
});

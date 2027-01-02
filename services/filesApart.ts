/*
 * A project's files (its video, dub, bank, clips) kept apart from its record
 * on disk. IndexedDB writes every Blob in a record again each time the record
 * is put, so one small edit of a project with a long dub wrote half a
 * gigabyte, three times over (2026-12-26: 84 GB in 23 minutes of editing).
 * Now the record holds a reference where a file was, and each file is
 * written once, when it is new (services/storageService.ts).
 */

const FILE_REF = '__dhvaniFile';
/** Set on a record whose files are apart: only those are walked when read. */
export const FILES_APART = 'filesApart';
/** Files smaller than this stay in the record: a subtitle file made again with every edit is no work to write. */
export const APART_MIN_BYTES = 64 * 1024;

type FileRef = { [FILE_REF]: string };

const isRef = (value: object): value is FileRef => typeof (value as Partial<FileRef>)[FILE_REF] === 'string';

const isPlain = (value: object) => {
  if (Array.isArray(value)) return true;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/** Each file's id, for as long as the page holds it: the same file is the same row on disk. */
const ids = new WeakMap<Blob, string>();
let made = 0;
const idOf = (blob: Blob) => {
  let id = ids.get(blob);
  if (!id) {
    id = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${(made += 1)}-${Math.random().toString(36).slice(2)}`;
    ids.set(blob, id);
  }
  return id;
};

/** The id a file is on disk by; undefined when it was never saved apart. */
export const fileIdOf = (blob: Blob) => ids.get(blob);
/** Says that `copy` is the file on disk by `id`, so a save does not write it a second time. */
export const isFileById = (copy: Blob, id: string) => void ids.set(copy, id);

/**
 * Parts of a project seen to hold no file, so a save walks only what is new.
 * (One a file was put into afterwards keeps it in the record: saved all the
 * same, only not apart.)
 */
const withoutFiles = new WeakSet<object>();

/**
 * `record` with a reference in place of every file in it, and those files by
 * id. What holds no file is the very same object as before: IndexedDB writes
 * an object held twice once, which the undo history relies on.
 */
export const takeFilesApart = (record: Record<string, unknown>): { record: Record<string, unknown>; files: Map<string, Blob> } => {
  const files = new Map<string, Blob>();
  const done = new Map<object, unknown>();
  const walk = (value: unknown): unknown => {
    if (value === null || typeof value !== 'object') return value;
    if (value instanceof Blob) {
      if (value.size < APART_MIN_BYTES) return value;
      const id = idOf(value);
      files.set(id, value);
      return { [FILE_REF]: id };
    }
    if (withoutFiles.has(value) || !isPlain(value)) return value;
    if (done.has(value)) return done.get(value);
    done.set(value, value);
    let out: unknown = value;
    let holds = false;
    for (const [key, item] of Object.entries(value)) {
      const next = walk(item);
      if (item instanceof Blob) holds = true;
      if (next === item) continue;
      if (out === value) out = Array.isArray(value) ? value.slice() : { ...value };
      (out as Record<string, unknown>)[key] = next;
    }
    if (out === value && !holds) withoutFiles.add(value);
    done.set(value, out);
    return out;
  };
  const out = walk(record) as Record<string, unknown>;
  return { record: { ...out, [FILES_APART]: 1 }, files };
};

/**
 * A record just read from disk with its files put back, in place. Throws when
 * one of them is not there: the project is then left on disk untouched, as
 * one that cannot be read, rather than opened (and saved) without it.
 */
export const putFilesBack = <T extends object>(record: T, files: ReadonlyMap<string, Blob>): T => {
  if (!(FILES_APART in record)) return record;
  const seen = new Set<object>();
  const back = (value: unknown): unknown => {
    if (value === null || typeof value !== 'object' || value instanceof Blob || !isPlain(value)) return value;
    if (isRef(value)) {
      const id = value[FILE_REF];
      const file = files.get(id);
      if (!file) throw new Error(`A file of the project is missing from storage (${id}).`);
      ids.set(file, id);
      return file;
    }
    if (seen.has(value)) return value;
    seen.add(value);
    for (const [key, item] of Object.entries(value)) {
      const next = back(item);
      if (next !== item) (value as Record<string, unknown>)[key] = next;
    }
    return value;
  };
  back(record);
  delete (record as Record<string, unknown>)[FILES_APART];
  return record;
};

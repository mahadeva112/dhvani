import type { VideoLook } from './videoLooks';

/*
 * The Gallery of the Color page (Studio step 3, 2026-12-30), as Resolve's: a
 * still of a shot with its colours, to put on another shot or to look at
 * beside it. Kept on this computer, each with the project it is from.
 */

/** All of a look but where it is. */
export type StillLook = Omit<VideoLook, 'id' | 'start' | 'end' | 'versions' | 'version' | 'showOnly'>;
export interface GradeStill {
  id: string;
  name: string;
  project: string;
  projectName?: string;
  /** When it was taken, ms. */
  at: number;
  picture: Blob;
  look: StillLook;
}

export const stillLook = ({ id: _i, start: _s, end: _e, versions: _v, version: _n, showOnly: _o, ...look }: VideoLook): StillLook => look;
/** A still's colours on a look: where it is, and its versions, stay its own. */
export const wearStill = (to: VideoLook, still: StillLook): VideoLook => ({ ...still, id: to.id, start: to.start, end: to.end, ...(to.versions && { versions: to.versions }), ...(to.version !== undefined && { version: to.version }) });
/** "3" when "1" and "2" are there. */
export const nextName = (stills: Pick<GradeStill, 'name'>[]): string => {
  let n = 1;
  while (stills.some((s) => s.name === `Still ${n}`)) n++;
  return `Still ${n}`;
};

const DB = 'dhvani-gallery';
const STORE = 'stills';
const open = () =>
  new Promise<IDBDatabase>((done, fail) => {
    const ask = indexedDB.open(DB, 1);
    ask.onupgradeneeded = () => ask.result.createObjectStore(STORE, { keyPath: 'id' });
    ask.onsuccess = () => done(ask.result);
    ask.onerror = () => fail(ask.error);
  });
const run = async <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await open();
  try {
    return await new Promise<T>((done, fail) => {
      const tx = db.transaction(STORE, mode);
      const ask = work(tx.objectStore(STORE));
      tx.oncomplete = () => done(ask.result);
      tx.onerror = tx.onabort = () => fail(tx.error ?? new Error('The still could not be kept.'));
    });
  } finally {
    db.close();
  }
};
export const readStills = async (): Promise<GradeStill[]> => ((await run('readonly', (s) => s.getAll())) as GradeStill[]).sort((a, b) => b.at - a.at);
export const keepStill = (still: GradeStill) => run('readwrite', (s) => s.put(still));
export const dropStill = (id: string) => run('readwrite', (s) => s.delete(id));

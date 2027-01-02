import { BatchJob } from "../types";
import { fileIdOf, isFileById, putFilesBack, takeFilesApart } from "./filesApart";
import { trackSave } from "./pendingSaves";
import { isPackedHistory, packHistory, unpackHistory, type KnownPacks } from "./historyPacks";
import { fromStoredHistory, isStoredHistory, shareWithHistory } from "./projectHistory";
import { openLinked, savedVideo } from "./fileLinks";
import { saveLanes } from "./saveLanes";
import { copiesToDrop } from "./binCopies";
import type { KeptCopy, LightAbout } from "./lightCopies";

const DB_NAME = "DhvaniDB";
const STORE_NAME = "jobs";
/** The banks of earlier Syncs, for undo past a Sync (services/projectHistory.ts): written once each, apart from the project. */
const HISTORY_STORE = "historyBanks";
/** The video added for review, one per project: a copy, so it is there after a restart even if the original moves. */
const REVIEW_VIDEO_STORE = "reviewVideos";
/** The files of the projects, a row each (services/filesApart.ts), written once and let go when their project no longer holds them. */
const FILE_STORE = "projectFiles";
const DB_VERSION = 4;
/**
 * Where a project's undo history is kept on disk, most of it in files of its
 * own written once (services/historyPacks.ts); `projectHistory` itself is left empty there,
 * so a Dhvani from before it opens the project without its undo steps
 * rather than failing on them.
 */
const STORED_HISTORY = "storedHistory";
/** Each project's history packs as last saved or read, by project, so a save makes only the new ones. */
const packsOf = new Map<string, KnownPacks>();
/** How long an edit's save waits for the rest of the edit: one edit changes the project two or three times. */
const EDIT_SAVE_WAIT_MS = 300;

/**
 * Opens the IndexedDB database.
 */
const openDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(HISTORY_STORE)) {
        db.createObjectStore(HISTORY_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(REVIEW_VIDEO_STORE)) {
        db.createObjectStore(REVIEW_VIDEO_STORE, { keyPath: "id" });
      }
      // Projects saved before hold their files themselves, and go on doing so until their next save.
      if (!db.objectStoreNames.contains(FILE_STORE)) {
        db.createObjectStore(FILE_STORE, { keyPath: "id" });
      }
    };

    request.onsuccess = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      // A newer Dhvani in another tab waits for this one to let go of the storage.
      db.onversionchange = () => db.close();
      resolve(db);
    };

    request.onblocked = () => console.warn("Dhvani's storage is held by another open Dhvani tab; close or reload it.");

    request.onerror = (event) => {
      reject((event.target as IDBOpenDBRequest).error);
    };
  });
};

/**
 * Saves or updates a job in IndexedDB.
 * We must strip non-serializable fields like AudioBuffers and object URLs (which are useless after reload).
 */
export const saveJobToStorage = (job: BatchJob): Promise<void> => trackSave(lanes.save(job.id, job));

/** The same for an edit: in a moment, with what else the edit changes. Closing the app waits for it as for any save. */
export const saveEditToStorage = (job: BatchJob): Promise<void> => trackSave(lanes.save(job.id, job, EDIT_SAVE_WAIT_MS));

/** True while a big video is being added as a smaller copy: its original is only in memory. */
export const isAddingSmaller = (job: Pick<BatchJob, "smallerVideo">) =>
  job.smallerVideo?.mode === "adding" && job.smallerVideo.state === "running";

// '|' then '}' : every key `${jobId}|…` sorts between them (the ids after it are letters, digits and dashes).
const rowsOf = (jobId: string) => IDBKeyRange.bound(`${jobId}|`, `${jobId}|}`);
const fileKey = (jobId: string, fileId: string) => `${jobId}|${fileId}`;

/**
 * Writes a project: its record, and the files in it that are not on disk
 * yet, together. Either all of it is written or none, so what was there
 * before (a project saved with its files inside it, too) is only replaced by
 * a whole one.
 */
const writeJob = async (job: BatchJob): Promise<void> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    // A big video kept as a link (fileLinks.ts) is saved as the link only, while the project's file is
    // still that very file; a file put in its place since (a smaller copy, a changed voice) is saved as before.
    const video = savedVideo(job);
    const history = job.projectHistory ? packHistory(job.projectHistory, packsOf.get(job.id)) : null;
    if (history) packsOf.set(job.id, history.known);
    else packsOf.delete(job.id);
    // Create a clone that only contains serializable data (File, Blob, strings, numbers, objects)
    // We EXCLUDE: audioBuffer, synthAudioBuffer, syncedAudioBuffer, synthesizedAudioUrl, syncedAudioUrl, srtUrl
    const serializableJob = {
      ...job,
      /*
       * A big video being added as a smaller copy is not saved while the copy
       * is made: saving it would put the whole original in Dhvani's storage,
       * which is what the copy is for. Should Dhvani close before it is ready,
       * the project opens without its video (smallerVideo says so).
       */
      file: isAddingSmaller(job) ? null : video.file,
      fileLink: video.fileLink,
      audioBuffer: null, // Cannot store
      synthAudioBuffer: null, // Cannot store
      syncedAudioBuffer: null, // Cannot store
      synthesizedAudioUrl: null, // Revoked on reload
      syncedAudioUrl: null, // Revoked on reload
      srtUrl: null, // Revoked on reload
      projectHistory: null,
      [STORED_HISTORY]: history?.stored ?? null,
    };

    const { record, files } = takeFilesApart(serializableJob);

    const transaction = db.transaction([STORE_NAME, FILE_STORE], "readwrite");
    const store = transaction.objectStore(FILE_STORE);
    let failure: unknown = null;
    const onDisk = store.getAllKeys(rowsOf(job.id));
    onDisk.onsuccess = () => {
      try {
        const kept = new Set(onDisk.result);
        for (const [id, file] of files) {
          const key = fileKey(job.id, id);
          if (!kept.delete(key)) store.put({ id: key, jobId: job.id, file });
        }
        // What is left the project no longer holds, its undo history included.
        for (const key of kept) store.delete(key);
        transaction.objectStore(STORE_NAME).put(record);
      } catch (err) {
        failure = err;
        transaction.abort();
      }
    };

    // Saved only once the transaction completes: a put that succeeded can still be lost if it is cut short.
    transaction.oncomplete = () => {
      db.close();
      resolve();
    };
    transaction.onabort = () => {
      db.close();
      reject(failure ?? transaction.error ?? new Error("The project could not be written."));
    };
  });
};

const lanes = saveLanes(writeJob);

/**
 * A project as read from disk, its undo history back in the form the app
 * uses, its script and dub sharing their objects with it again. Should that fail, the project opens without
 * its undo steps rather than not at all.
 */
const fromDisk = async (stored: BatchJob): Promise<BatchJob> => {
  const { [STORED_HISTORY]: kept, ...read } = stored as BatchJob & { [STORED_HISTORY]?: unknown };
  // A smaller copy still being made when Dhvani closed was never finished: the page that made it is gone.
  const job = read.smallerVideo?.state === "running" ? { ...read, smallerVideo: { ...read.smallerVideo, state: "interrupted" as const, seen: false } } : read;
  if (!isPackedHistory(kept) && !isStoredHistory(kept)) return job as BatchJob;
  try {
    if (isPackedHistory(kept)) {
      const { history, known } = await unpackHistory(kept);
      packsOf.set(job.id, known);
      return { ...job, ...shareWithHistory(job as BatchJob, history), projectHistory: history } as BatchJob;
    }
    return { ...job, projectHistory: fromStoredHistory(kept) } as BatchJob;
  } catch (err) {
    console.warn("A project's undo history could not be read back; it opens without it:", err);
    return job as BatchJob;
  }
};

/** Every project that can be read, and the ids of any that could not (left on disk untouched). */
export interface StoredJobs {
  jobs: BatchJob[];
  unreadable: string[];
}

/**
 * Retrieves all jobs from IndexedDB. Read together when it can be; when one
 * project cannot be read (a file of its audio lost), all of them would fail
 * together, so they are then read one at a time and only that one is left out.
 * Nothing is ever deleted here.
 */
export const getAllJobsFromStorage = async (): Promise<StoredJobs> => {
  const db = await openDB();
  const read = <T>(run: (store: IDBObjectStore) => IDBRequest<T>, name = STORE_NAME) =>
    new Promise<T>((resolve, reject) => {
      const request = run(db.transaction([name], "readonly").objectStore(name));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  /** A project's files by id, each a handle: nothing of them is read into memory. */
  const withFiles = async (job: BatchJob) => {
    const rows = await read((store) => store.getAll(rowsOf(job.id)) as IDBRequest<{ id: string; file: Blob }[]>, FILE_STORE);
    return putFilesBack(job, new Map(rows.map((row) => [row.id.slice(job.id.length + 1), row.file])));
  };
  try {
    const stored = await Promise.all((await read((store) => store.getAll() as IDBRequest<BatchJob[]>)).map(withFiles));
    return { jobs: await withLinkedFiles(await Promise.all(stored.map(fromDisk))), unreadable: [] };
  } catch (err) {
    console.warn("Projects could not be read together; reading them one at a time:", err);
  }
  const keys = await read((store) => store.getAllKeys());
  const jobs: BatchJob[] = [];
  const unreadable: string[] = [];
  for (const key of keys) {
    try {
      const job = await read((store) => store.get(key) as IDBRequest<BatchJob | undefined>);
      if (job) jobs.push(await fromDisk(await withFiles(job)));
    } catch (err) {
      console.warn(`Project ${String(key)} could not be read:`, err);
      unreadable.push(String(key));
    }
  }
  return { jobs: await withLinkedFiles(jobs), unreadable };
};

/**
 * The copy of a project's file kept on this computer, for when the file it
 * was picked from can no longer be read: one exported again, moved or deleted
 * while its project is open. Null when there is none (not saved yet, or a big
 * video kept as a link only).
 */
export const getKeptCopy = async (file: File): Promise<File | null> => {
  const id = fileIdOf(file);
  if (!id) return null;
  const db = await openDB();
  try {
    const read = <T>(run: (store: IDBObjectStore) => IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        const request = run(db.transaction([FILE_STORE], "readonly").objectStore(FILE_STORE));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const key = (await read((store) => store.getAllKeys())).find((k) => String(k).endsWith(`|${id}`));
    const row = key === undefined ? undefined : await read((store) => store.get(key) as IDBRequest<{ file: Blob } | undefined>);
    if (!(row?.file instanceof Blob) || row.file.size !== file.size) return null;
    const copy = row.file instanceof File ? row.file : new File([row.file], file.name, { type: row.file.type || file.type });
    isFileById(copy, id);
    return copy;
  } finally {
    db.close();
  }
};

/**
 * Projects whose video is kept as a link get the file back from it where this
 * browser already allows reading it; the others open without it until the
 * user opens it (Open video), as a project with no video does.
 */
const withLinkedFiles = (jobs: BatchJob[]) =>
  Promise.all(
    jobs.map(async (job) => {
      if (job.file || !job.fileLink) return job;
      const file = await openLinked(job.fileLink).catch(() => 'denied' as const);
      return file instanceof File ? { ...job, file } : job;
    })
  );

/**
 * Deletes a specific job by ID, the banks its history kept and its review video.
 */
export const deleteJobFromStorage = async (id: string): Promise<void> => {
  // A save still waiting would bring the project back.
  await lanes.clear(id);
  packsOf.delete(id);
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_NAME, FILE_STORE, HISTORY_STORE, REVIEW_VIDEO_STORE], "readwrite");
    transaction.objectStore(STORE_NAME).delete(id);
    transaction.objectStore(FILE_STORE).delete(rowsOf(id));
    transaction.objectStore(HISTORY_STORE).delete(rowsOf(id));
    transaction.objectStore(REVIEW_VIDEO_STORE).delete(id);
    transaction.objectStore(REVIEW_VIDEO_STORE).delete(proxyKey(id));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
};

/** A bank an earlier Sync made (or the dub file the voice changer made), kept for undo. */
export interface HistoryBank {
  epoch: string;
  blob: Blob;
  /** A bank of lines and takes, or a dub that is only a file. */
  kind: "bank" | "file";
}

const historyKey = (jobId: string, epoch: string) => `${jobId}|${epoch}`;

const historyRequest = async <T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const request = run(db.transaction([HISTORY_STORE], mode).objectStore(HISTORY_STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

/** The bank kept for Sync `epoch` of a project, or null. */
export const getHistoryBank = async (jobId: string, epoch: string): Promise<HistoryBank | null> => {
  const row = await historyRequest<{ epoch: string; blob: Blob; kind: "bank" | "file" } | undefined>("readonly", (store) => store.get(historyKey(jobId, epoch)));
  return row ? { epoch: row.epoch, blob: row.blob, kind: row.kind } : null;
};

/**
 * Keeps the bank of Sync `epoch`. Between Syncs a bank only grows, so a bank
 * kept already is replaced only by a longer one: it holds every take of it.
 */
export const saveHistoryBank = async (jobId: string, bank: HistoryBank): Promise<void> => {
  const kept = await getHistoryBank(jobId, bank.epoch);
  if (kept && kept.kind === bank.kind && kept.blob.size >= bank.blob.size) return;
  await trackSave(historyRequest("readwrite", (store) => store.put({ id: historyKey(jobId, bank.epoch), jobId, ...bank })));
};

/** Lets go of the banks of `epochs`. */
export const deleteHistoryBanks = async (jobId: string, epochs: string[]): Promise<void> => {
  for (const epoch of epochs) await historyRequest("readwrite", (store) => store.delete(historyKey(jobId, epoch)));
};

/** Every bank kept for a project's history, for a project file. */
export const getHistoryBanks = async (jobId: string): Promise<HistoryBank[]> => {
  const rows = await historyRequest<{ epoch: string; blob: Blob; kind: "bank" | "file" }[]>("readonly", (store) => store.getAll(rowsOf(jobId)));
  return rows.map((row) => ({ epoch: row.epoch, blob: row.blob, kind: row.kind }));
};

/**
 * Clears all jobs.
 */
export const clearAllJobsFromStorage = async (): Promise<void> => {
  await lanes.clear();
  packsOf.clear();
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([STORE_NAME, FILE_STORE, HISTORY_STORE, REVIEW_VIDEO_STORE], "readwrite");
    transaction.objectStore(STORE_NAME).clear();
    transaction.objectStore(FILE_STORE).clear();
    transaction.objectStore(HISTORY_STORE).clear();
    transaction.objectStore(REVIEW_VIDEO_STORE).clear();
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
};
const reviewVideoRequest = async <T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([REVIEW_VIDEO_STORE], mode);
    const request = run(transaction.objectStore(REVIEW_VIDEO_STORE));
    // A write is kept only once its transaction completes.
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () => reject(transaction.error ?? request.error);
    transaction.onabort = () => reject(transaction.error ?? request.error);
  });
};

/** The video added for review to project `jobId`, or null. Read back from disk; nothing is loaded into memory. */
export const getReviewVideo = async (jobId: string): Promise<File | null> => {
  const row = await reviewVideoRequest<{ file: Blob; name?: string } | undefined>("readonly", (store) => store.get(jobId));
  if (!row || !(row.file instanceof Blob)) return null;
  return row.file instanceof File ? row.file : new File([row.file], row.name || "Review video", { type: row.file.type });
};

/** Keeps a copy of `file` as project `jobId`'s review video, in place of any before. */
export const saveReviewVideo = async (jobId: string, file: File): Promise<void> => {
  await trackSave(reviewVideoRequest("readwrite", (store) => store.put({ id: jobId, file, name: file.name })));
};

/** Lets go of project `jobId`'s review video, and its proxy. */
export const deleteReviewVideo = async (jobId: string): Promise<void> => {
  await reviewVideoRequest("readwrite", (store) => store.delete(jobId));
  await reviewVideoRequest("readwrite", (store) => store.delete(proxyKey(jobId))).catch(() => undefined);
};

/*
 * Video edit's proxy (pack 8): a light copy of the project's video to edit
 * with, kept beside its review video. `of` names the video it was made
 * from, so a proxy of a video since replaced is not used.
 */
const proxyKey = (jobId: string) => `${jobId}#proxy`;

/** Project `jobId`'s proxy and the video it was made from, or null. */
export const getProxyVideo = async (jobId: string): Promise<{ file: File; of: string } | null> => {
  const row = await reviewVideoRequest<{ file: Blob; name?: string; of?: string } | undefined>("readonly", (store) => store.get(proxyKey(jobId)));
  if (!row || !(row.file instanceof Blob) || typeof row.of !== "string") return null;
  const file = row.file instanceof File ? row.file : new File([row.file], row.name || "Proxy.mp4", { type: "video/mp4" });
  return { file, of: row.of };
};

export const saveProxyVideo = async (jobId: string, file: File, of: string): Promise<void> => {
  await trackSave(reviewVideoRequest("readwrite", (store) => store.put({ id: proxyKey(jobId), file, name: file.name, of })));
};

export const deleteProxyVideo = async (jobId: string): Promise<void> => {
  await reviewVideoRequest("readwrite", (store) => store.delete(proxyKey(jobId)));
};

/** A big video has a light copy of it here, by the file it was made from (services/lightCopies.ts, binCopies.ts). */
const BIN_COPY = "#bin:";
type BinCopyRow = { id: string; file: Blob; name: string; used: number; about?: LightAbout };
export const getBinCopy = async (of: string): Promise<KeptCopy | null> => {
  const row = await reviewVideoRequest<BinCopyRow | undefined>("readonly", (store) => store.get(BIN_COPY + of));
  if (!row || !(row.file instanceof Blob)) return null;
  // Used now: the ones not used for longest are the first to go.
  void reviewVideoRequest("readwrite", (store) => store.put({ ...row, used: Date.now() })).catch(() => undefined);
  const copy = row.file instanceof File ? row.file : new File([row.file], row.name || "Copy.mp4", { type: row.file.type || "video/mp4" });
  return { copy, ...(row.about && { about: row.about }) };
};
export const deleteBinCopy = async (of: string): Promise<void> => {
  await reviewVideoRequest("readwrite", (store) => store.delete(BIN_COPY + of));
};
export const saveBinCopy = async (of: string, { copy, about }: KeptCopy): Promise<void> => {
  await reviewVideoRequest("readwrite", (store) => store.put({ id: BIN_COPY + of, file: copy, name: copy.name, used: Date.now(), ...(about && { about }) }));
  const rows = await reviewVideoRequest<BinCopyRow[]>("readonly", (store) => store.getAll(IDBKeyRange.bound(BIN_COPY, BIN_COPY + "\uffff")));
  for (const id of copiesToDrop(rows.map((r) => ({ id: r.id, size: r.file.size, used: r.used })))) await reviewVideoRequest("readwrite", (store) => store.delete(id));
};

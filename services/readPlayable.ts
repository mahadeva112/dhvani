import { lightCopies } from './lightCopiesApp';
import { playFile } from './playFile';

/**
 * Reads something of a video in the page with `read` (null: it could not).
 * Where the page cannot show the file (services/playFile.ts) its light copy is
 * read, made first when there is none: `onShare` hears how much of it is made.
 * Throws why, when it cannot be made.
 */
export const readPlayable = async <T>(file: File, read: (file: Blob) => Promise<T | null>, { signal, onShare }: { signal?: AbortSignal; onShare?: (share: number) => void } = {}): Promise<T | null> => {
  const own = await read(playFile(file));
  if (own !== null || signal?.aborted) return own;
  const copy = await lightCopies.ready(file, { signal, onShare });
  return copy && !signal?.aborted ? read(copy) : null;
};

/** Why `file` was not taken, in the user's words. */
export const cannotPlay = (file: File) => {
  const { error, only, state } = lightCopies.of(file);
  if (only && state === 'heavy') return `${file.name} was not brought in, as making its light copy was stopped. Bring it in again to go on.`;
  return error ? `${file.name} needs a light copy to be edited here, and it could not be made: ${error}` : `${file.name} cannot play here. Try an H.264 MP4 or WebM.`;
};
/** What is said while it is made. */
export const makingCopy = (file: File, share: number) => `${file.name}: making a light copy to show it with · ${Math.round(share * 100)}%`;

import { apiGetAudio, apiPutBlobLines, DhvaniApiError } from './apiClient.ts';

/*
 * Numbered pictures brought in as one video (server/lib/pictureSequence.js
 * makes it), and single pictures of a film's own kinds, which the page cannot
 * show, as a PNG.
 */

/** A film's own kinds: many of them are always a video, as nobody has photographs in them. */
const FILM = /\.(exr|dpx|tiff?)$/i;
const SCAN = /\.tiff?$/i;
const PHOTO = /\.(png|jpe?g|bmp|webp)$/i;
/** Fewer numbered photographs than this are photographs. */
const LEAST = 12;

export interface PictureSequence {
  /** As it is named in the bin: "shot_[0001-0240]". */
  name: string;
  files: File[];
  /** How many frames each stays: more than one where the numbers after it are missing. */
  stays: number[];
  frames: number;
}
export interface Apart {
  /** One video, no question: a film's own kinds. */
  sure: PictureSequence[];
  /** Photographs or a video: the user is asked. */
  ask: PictureSequence[];
  rest: File[];
}

/** Numbered pictures among `files`, put together; what is none stays in `rest`, in the order given. */
export const picturesApart = (files: File[]): Apart => {
  const groups = new Map<string, { n: number; digits: string; file: File }[]>();
  for (const file of files) {
    const film = FILM.test(file.name);
    if (!film && !PHOTO.test(file.name)) continue;
    const m = /^(.*?)(\d{1,9})(\.[^.]+)$/.exec(file.name);
    // One with no number is by itself.
    const name = m ? `${m[1]}|${m[3].toLowerCase()}` : `${file.name}|`;
    // The same number again is another folder's: each folder is one of its own.
    let key = `0|${name}`;
    for (let n = 1; groups.get(key)?.some((x) => x.n === (m ? Number(m[2]) : 0)); n++) key = `${n}|${name}`;
    groups.set(key, [...(groups.get(key) ?? []), { n: m ? Number(m[2]) : 0, digits: m?.[2] ?? '', file }]);
  }
  const out: Apart = { sure: [], ask: [], rest: [] };
  const taken = new Set<File>();
  for (const [key, all] of groups) {
    const list = [...all].sort((a, b) => a.n - b.n);
    const film = FILM.test(list[0].file.name);
    const span = list[list.length - 1].n - list[0].n + 1;
    // A handful of TIFFs are scanned photographs.
    const scans = SCAN.test(list[0].file.name) && list.length < LEAST;
    // Photographs of a day have numbers that jump, or are times; a render's go one by one, with few missing.
    if (!film && (list.length < LEAST || span > list.length * 1.2)) continue;
    // Far apart, they are single pictures with a number in their name.
    if (film && list.length > 1 && (scans || span > list.length * 20)) {
      for (const one of list) out.sure.push({ name: one.file.name.replace(/\.[^.]+$/, ''), files: [one.file], stays: [1], frames: 1 });
      list.forEach((x) => taken.add(x.file));
      continue;
    }
    const stays = list.map((x, i) => (i + 1 < list.length ? Math.max(1, list[i + 1].n - x.n) : 1));
    const prefix = key.slice(key.indexOf('|') + 1, key.lastIndexOf('|'));
    const name = list.length === 1 ? list[0].file.name.replace(/\.[^.]+$/, '') : `${prefix}[${list[0].digits}-${list[list.length - 1].digits}]`;
    (film ? out.sure : out.ask).push({ name, files: list.map((x) => x.file), stays, frames: stays.reduce((a, b) => a + b, 0) });
    list.forEach((x) => taken.add(x.file));
  }
  out.rest = files.filter((f) => !taken.has(f));
  return out;
};

/** The pictures as one body: how long the list is, the list, then each file. */
export const packed = ({ files, stays }: Pick<PictureSequence, 'files' | 'stays'>): Blob => {
  const kind = /\.([^.]+)$/.exec(files[0].name)![1].toLowerCase();
  const list = new TextEncoder().encode(JSON.stringify({ kind, pictures: files.map((f, n) => ({ size: f.size, stays: stays[n] })) }));
  const lead = new DataView(new ArrayBuffer(4));
  lead.setUint32(0, list.length, true);
  return new Blob([lead.buffer, list, ...files]);
};

/** A video of them at `fps`, or a PNG of a single one. */
export const makeSequence = async (sequence: PictureSequence, fps: number, { signal, onShare }: { signal?: AbortSignal; onShare?: (share: number) => void } = {}): Promise<File> => {
  let finished: { id: string; still?: boolean } | null = null;
  let failure: DhvaniApiError | null = null;
  onShare?.(0);
  await apiPutBlobLines(
    `/media/sequence?fps=${fps}`,
    packed(sequence),
    (line) => {
      if (typeof line.progress === 'number') onShare?.(line.progress);
      if (line.done) finished = line as unknown as { id: string; still?: boolean };
      if (line.error) failure = new DhvaniApiError(line.error.message, { code: line.error.code });
    },
    { signal }
  );
  if (failure) throw failure;
  if (!finished) throw new DhvaniApiError('Making a video of the pictures stopped before it was finished.', { code: 'sequence_failed' });
  const { id, still } = finished as { id: string; still?: boolean };
  const blob = await apiGetAudio(`/media/smaller/${encodeURIComponent(id)}`, { signal, retry: false });
  return still ? new File([blob], `${sequence.name}.png`, { type: 'image/png' }) : new File([blob], `${sequence.name}.mov`, { type: 'video/quicktime' });
};

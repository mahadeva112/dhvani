import { isImageFile, mediaKey, type MediaItem } from './videoEdit.ts';

export const MEDIA_DRAG_TYPE = 'application/x-dhvani-media';
const audio = 'wav wave mp3 flac ogg oga opus m4a aac aif aiff caf weba mka'.split(' ');
const video = 'mp4 m4v mov webm mkv avi mpeg mpg ts mts m2ts 3gp wmv ogv mxf flv'.split(' ');
export const AUDIO_ACCEPT = ['audio/*', ...audio.map(ext => '.' + ext)].join(',');
export const VIDEO_ACCEPT = ['video/*', ...video.map(ext => '.' + ext), 'image/png', 'image/jpeg', 'image/webp', '.gif', '.bmp', '.exr', '.dpx', '.tif', '.tiff'].join(',');

export function kindOf(file: Pick<File, 'name' | 'type'>): MediaItem['kind'] | null {
  if (isImageFile(file)) return 'image';
  if (/^audio\//i.test(file.type)) return 'audio';
  if (/^video\//i.test(file.type)) return 'video';
  const ext = /\.([^.]+)$/.exec(file.name)?.[1].toLowerCase();
  if (ext && audio.includes(ext)) return 'audio';
  return ext && video.includes(ext) ? 'video' : null;
}

/** The bin with `added` in it: a file that is there by now is not put there twice; a part of one is always its own. */
export const withMedia = (bin: MediaItem[], added: MediaItem[]): MediaItem[] => [...bin, ...added.filter((a) => a.sub || !bin.some((m) => !m.sub && mediaKey(m.file) === mediaKey(a.file)))];

/** A video track as it is on screen: where it is, and whether nothing is on it. */
export interface TrackOnScreen {
  track: number;
  top: number;
  bottom: number;
  empty: boolean;
}
/**
 * The track over the top one, for a file held above them all, as DaVinci Resolve makes one there: a new one, or the top
 * one itself while nothing is on it. `edge` is where "above" ends. Tracks scrolled out over `paneTop` still count.
 */
export const trackOver = (tracks: TrackOnScreen[], paneTop: number): { track: number; fresh: boolean; edge: number } | null => {
  const seen = tracks.filter((t) => t.bottom > Math.max(t.top, paneTop));
  if (seen.length === 0) return null;
  const top = tracks.reduce((a, b) => (b.track > a.track ? b : a));
  const fresh = top.track < 2 || !top.empty;
  return { track: fresh ? top.track + 1 : top.track, fresh, edge: Math.min(...seen.map((t) => Math.max(t.top, paneTop))) };
};

/** The bin's item being dragged: a file dropped on the timeline says which it is, not that only a subclip of it was meant. */
export const draggedMedia: { current: MediaItem | null } = { current: null };
/** The stretch meant when `file` lands: the dragged subclip's, or none. */
export const droppedSpan = (file: File): { from: number; to: number } | null => {
  const item = draggedMedia.current;
  return item?.sub && mediaKey(item.file) === mediaKey(file) ? item.sub : null;
};

// Some browsers carry only the custom type on a drag from the media bin.
export function droppedFiles(data: Pick<DataTransfer, 'files' | 'getData' | 'items'>, resolve?: (id: string) => File | undefined): File[] {
  const id = data.getData(MEDIA_DRAG_TYPE);
  const original = id && resolve?.(id);
  if (original) return [original];
  if (data.files.length) return Array.from(data.files);
  return Array.from(data.items).flatMap(item => {
    const file = item.kind === 'file' && item.getAsFile();
    return file ? [file] : [];
  });
}

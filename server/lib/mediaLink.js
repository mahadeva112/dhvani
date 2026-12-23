/*
 * A pasted link, read without asking anyone: a YouTube video, a Google Drive
 * file or a Drive folder. Used by the page too (the first page's link field),
 * so nothing from Node is imported here.
 */

const YT = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|embed\/|live\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/i;
const DRIVE_FOLDER = /drive\.google\.com\/(?:drive\/(?:u\/\d+\/)?(?:mobile\/)?folders\/|(?:embedded)?folderview\?(?:[^#\s]*&)?id=)([A-Za-z0-9_-]{10,})/i;
const DRIVE_FILE = /drive(?:\.usercontent)?\.google\.com\/(?:a\/[^/\s]+\/)?(?:file\/(?:u\/\d+\/)?d\/|(?:open|uc|download|thumbnail)\?(?:[^#\s]*&)?id=)([A-Za-z0-9_-]{10,})/i;
const KEY = /[?&]resourcekey=([A-Za-z0-9_-]+)/i;

/**
 * { kind: 'youtube' | 'drive' | 'folder', id, key } for a link this can bring
 * in, or null. `key` is Drive's resource key, which older shared links need.
 */
export const parseMediaLink = (raw) => {
  const text = String(raw || '').trim();
  const yt = YT.exec(text);
  if (yt) return { kind: 'youtube', id: yt[1], key: '' };
  const key = KEY.exec(text)?.[1] || '';
  const folder = DRIVE_FOLDER.exec(text);
  if (folder) return { kind: 'folder', id: folder[1], key };
  const file = DRIVE_FILE.exec(text);
  if (file) return { kind: 'drive', id: file[1], key };
  return null;
};

/** The page a link opens in the browser. */
export const mediaLinkUrl = ({ kind, id, key }) => {
  if (kind === 'youtube') return `https://www.youtube.com/watch?v=${id}`;
  const query = key ? `?resourcekey=${key}` : '';
  return kind === 'folder' ? `https://drive.google.com/drive/folders/${id}${query}` : `https://drive.google.com/file/d/${id}/view${query}`;
};

/** Why a link that is not one of these cannot be used, in words that say what to paste instead. */
export const badLinkMessage = (raw) => {
  const text = String(raw || '').trim();
  if (/docs\.google\.com\//i.test(text)) return 'This is a Google document, not a video. Paste the link of a video or audio file in Drive.';
  if (/youtube\.com\/(playlist|@|channel|c\/)/i.test(text)) return 'This is a YouTube channel or playlist. Open one video and copy its link.';
  return 'This is not a YouTube or Google Drive link. Copy the link from the video’s page, or from Share in Drive.';
};

const MEDIA = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', mkv: 'video/x-matroska', webm: 'video/webm', avi: 'video/x-msvideo',
  wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', flac: 'audio/flac', ogg: 'audio/ogg', aac: 'audio/aac', opus: 'audio/ogg',
};
const extOf = (name) => /\.([A-Za-z0-9]{2,5})$/.exec(String(name || ''))?.[1].toLowerCase() || '';

/** The type of an audio or video file by its name, or '' when it is neither. */
export const mediaTypeOf = (name) => MEDIA[extOf(name)] || '';

/** A name any system accepts for a file: no slashes, colons or ends that Windows drops. */
export const safeFileName = (name, ext = '') => {
  const clean = String(name || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const own = ext ? '' : extOf(clean);
  const stem = [...(own ? clean.slice(0, -own.length - 1) : clean)].slice(0, 110).join('').replace(/[. ]+$/, '') || 'Video';
  const end = ext || own;
  return end ? `${stem}.${end}` : stem;
};

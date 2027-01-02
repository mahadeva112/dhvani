import { DhvaniApiError } from './apiClient';
import { createLightCopies } from './lightCopies';
import { readVideoInfo } from './smallerVideo';
import { deleteBinCopy, getBinCopy, saveBinCopy } from './storageService';
import { LIGHT_WITH_SOUND, makeLightCopy } from './videoAnalyse';
import { setStandIn } from './playFile';
import { formatAtFault, lightSide, readVideoFacts } from './videoFacts';

/*
 * The app's one store of light copies (services/lightCopies.ts), with this
 * computer's storage and the local server behind it.
 */

const AUTO_KEY = 'dhvani.lightCopies';
/** Kept from when V1's copy was a proxy made on a button. */
const PLAY_KEY = 'dhvani.proxyOff';
const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not kept: it is as it was the next time.
  }
};

type PageInfo = { duration: number; width: number; height: number };
/** What the page reads of a video: its length and its size as it is shown; 'no' when it cannot show it (its sound alone may play); null when it did not answer. */
const openInPage = (file: File, timeoutMs = 8000): Promise<PageInfo | 'no' | null> =>
  new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    const done = (info: PageInfo | 'no' | null) => {
      clearTimeout(timer);
      video.onloadedmetadata = video.onerror = null;
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      resolve(info);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    video.preload = 'metadata';
    video.muted = true;
    video.onloadedmetadata = () => done(!video.videoWidth ? 'no' : Number.isFinite(video.duration) ? { duration: video.duration, width: video.videoWidth, height: video.videoHeight } : null);
    video.onerror = () => done('no');
    video.src = url;
  });

/** What the server says of a file no copy can, or need, be made of. */
const NEVER = new Set(['no_video', 'has_alpha', 'already_small']);

export const lightCopies = createLightCopies(
  {
    facts: async (file) => {
      const facts = await readVideoFacts(async (from, to) => new Uint8Array(await file.slice(from, to).arrayBuffer()), file.size);
      // Its length, and its size as it is shown (a phone's picture lies on its side in the file).
      const info = await openInPage(file);
      if (info === 'no') return { ...facts, seconds: 0, ...(formatAtFault(facts.codec) && { plays: false }) };
      return { ...facts, ...(info && { width: info.width, height: info.height }), seconds: info?.duration ?? 0 };
    },
    kept: getBinCopy,
    keep: saveBinCopy,
    drop: deleteBinCopy,
    make: (file, facts, { signal, asked, onShare }) => makeLightCopy(file, file.name, Math.max(facts.plays === false ? 240 : 0, lightSide(facts, facts.seconds)), { signal, quiet: !asked && facts.plays !== false, only: facts.plays === false, onProgress: (p) => onShare(p.phase === 'work' ? p.share : 0) }),
    // As long as the video, to the frame: the playhead goes by it.
    sound: async (copy, seconds) => copy.name.endsWith(LIGHT_WITH_SOUND) && Math.abs(((await readVideoInfo(copy, 8000))?.duration ?? 0) - seconds) < 0.1,
    address: (file) => URL.createObjectURL(file),
    letGo: (url) => URL.revokeObjectURL(url),
    standIn: setStandIn,
    never: (err) => err instanceof DhvaniApiError && NEVER.has(err.code ?? ''),
  },
  { auto: read(AUTO_KEY) !== '0', play: read(PLAY_KEY) !== '1' }
);

export const setLightAuto = (on: boolean) => {
  write(AUTO_KEY, on ? '1' : '0');
  lightCopies.setAuto(on);
};
export const setLightPlay = (on: boolean) => {
  write(PLAY_KEY, on ? '0' : '1');
  lightCopies.setPlay(on);
};

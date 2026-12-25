/**
 * Watches a <video> the app shows and says in backend.log, and so in a
 * problem report, when it does not open, stops while it should play, or
 * loses its frames. Before, a picture that failed said so on the screen only,
 * and one that never opened was a black box that nothing told of.
 *
 * It only looks: it never seeks, pauses or reloads the picture. A line names
 * no file and holds no words of the project, only what the file is made of.
 */
import { logToBackend } from './apiClient.ts';

/** The parts of a <video> element this reads. */
export interface WatchedVideo {
  readonly currentTime: number;
  readonly readyState: number;
  readonly seeking: boolean;
  readonly playbackRate: number;
  getVideoPlaybackQuality?: () => { droppedVideoFrames: number; totalVideoFrames: number };
}

/** What the picture should be doing now: whether it should move, and the player's clock, seconds. */
export interface Expected {
  playing: boolean;
  clock: number;
}

/** A picture is looked at this often, ms. */
export const LOOK_EVERY = 1000;
/** Waiting this long, ms, is worth a line. */
export const STUCK_AFTER = 4000;
/** Two looks further apart than this, ms: the page itself stood still (sleep, a freeze), which is not the picture's doing. */
const GAP = 3500;
/** Lost frames are counted over this long, ms. */
const FRAMES_OVER = 10_000;
/** A line when at least this share of them, and this many, never showed. */
const LOST_SHARE = 0.2;
const LOST_LEAST = 30;
/** This many jumps back onto the clock within FRAMES_OVER is a picture that stutters. */
const JUMPS = 4;

const secs = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;

/** Watches one picture; `say` gets each line. Call `look` every LOOK_EVERY. */
export const createVideoWatch = (say: (line: string) => void) => {
  let lookedAt: number | null = null;
  let time = -1;
  let clock = 0;
  /** When the picture last did what it should. */
  let fineAt = 0;
  let told = false;
  let frames: { at: number; dropped: number; total: number } | null = null;
  let jumps: number[] = [];

  const fine = (now: number) => {
    if (told) say(`it goes on after ${secs(now - fineAt)}`);
    told = false;
    fineAt = now;
  };
  const restart = (now: number) => {
    // Hidden or asleep: no telling how it ended, so nothing is said of it.
    told = false;
    fineAt = now;
    frames = null;
    jumps = [];
  };

  return {
    look(v: WatchedVideo, expected: Expected, now: number, hidden = false) {
      const first = lookedAt === null;
      const gap = !first && now - lookedAt! > GAP;
      const clockRan = Math.abs(expected.clock - clock) > 0.2;
      lookedAt = now;
      clock = expected.clock;
      if (first || gap || hidden) {
        restart(now);
        time = v.currentTime;
        return;
      }
      const moved = Math.abs(v.currentTime - time) > 0.001;
      time = v.currentTime;
      const opening = v.readyState < 2;
      const seeking = v.seeking && !moved;
      // Its clock must run too: audio that waits holds the picture on purpose.
      const still = expected.playing && !moved && clockRan;
      if (!opening && !seeking && !still) {
        fine(now);
      } else if (!told && now - fineAt >= STUCK_AFTER) {
        told = true;
        say(
          v.readyState < 1
            ? `it has not opened for ${secs(now - fineAt)}`
            : opening
              ? `it has no picture for ${secs(now - fineAt)}`
              : seeking
                ? `a jump to another moment has not landed for ${secs(now - fineAt)}`
                : `it stands still for ${secs(now - fineAt)} while the sound plays`
        );
      }

      const q = v.getVideoPlaybackQuality?.();
      // Played fast, frames are left out on purpose.
      if (!q || !expected.playing || v.playbackRate > 1.2) {
        frames = null;
        return;
      }
      if (!frames || q.totalVideoFrames < frames.total) {
        frames = { at: now, dropped: q.droppedVideoFrames, total: q.totalVideoFrames };
      } else if (now - frames.at >= FRAMES_OVER) {
        const lost = q.droppedVideoFrames - frames.dropped;
        const all = q.totalVideoFrames - frames.total;
        if (lost >= LOST_LEAST && lost / all >= LOST_SHARE) say(`it stutters: ${lost} of ${all} frames in ${secs(now - frames.at)} were not shown`);
        frames = { at: now, dropped: q.droppedVideoFrames, total: q.totalVideoFrames };
      }
    },
    /** The picture had fallen off the clock while playing and was put back with a jump. */
    jumped(now: number) {
      jumps = [...jumps.filter((at) => now - at < FRAMES_OVER), now];
      if (jumps.length < JUMPS) return;
      say(`it stutters: ${jumps.length} jumps back onto the sound within ${secs(FRAMES_OVER)}`);
      jumps = [];
    },
  };
};

/* ------------------------------------------------------- what the file is */

const CODECS: Record<string, string> = {
  avc1: 'H.264', avc3: 'H.264', hvc1: 'HEVC', hev1: 'HEVC', dvh1: 'Dolby Vision', dvhe: 'Dolby Vision', av01: 'AV1', vp08: 'VP8', vp09: 'VP9', mp4v: 'MPEG-4',
  apcn: 'ProRes', apch: 'ProRes', apcs: 'ProRes', apco: 'ProRes', ap4h: 'ProRes', ap4x: 'ProRes', AVdh: 'DNxHR', AVdn: 'DNxHD', jpeg: 'Motion JPEG',
};
const AVC_KIND: Record<number, string> = { 110: ' 10-bit', 122: ' 4:2:2', 244: ' 4:4:4' };
const HEVC_KIND: Record<number, string> = { 2: ' 10-bit', 4: ' 4:2:2 or more' };

const ascii = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
};

/** The picture's codec in an MP4 or MOV's `moov`, or in the first part of a WebM or MKV; null when none is known. */
export const codecIn = (bytes: Uint8Array): string | null => {
  const s = ascii(bytes);
  for (let i = s.indexOf('stsd'); i >= 0; i = s.indexOf('stsd', i + 4)) {
    const name = CODECS[s.slice(i + 16, i + 20)];
    if (!name) continue;
    const after = s.slice(i, i + 1200);
    const avc = after.indexOf('avcC');
    const hevc = after.indexOf('hvcC');
    const kind = name === 'H.264' && avc > 0 ? AVC_KIND[after.charCodeAt(avc + 5)] : name === 'HEVC' && hevc > 0 ? HEVC_KIND[after.charCodeAt(hevc + 5) & 31] : '';
    return name + (kind ?? '');
  }
  const mkv = /V_(VP8|VP9|AV1|MPEG4\/ISO\/AVC|MPEGH\/ISO\/HEVC)/.exec(s);
  return mkv ? ({ 'MPEG4/ISO/AVC': 'H.264', 'MPEGH/ISO/HEVC': 'HEVC' }[mkv[1]] ?? mkv[1]) : null;
};

type ReadPart = (start: number, end: number) => Promise<Uint8Array>;
/** At most this much of a file's `moov` is read. */
const MOOV_READ = 4 * 1024 * 1024;

/** Finds the codec reading only the file's headers, wherever its `moov` is. */
export const readCodec = async (read: ReadPart, size: number): Promise<string | null> => {
  let at = 0;
  for (let n = 0; n < 32 && at + 8 <= size; n++) {
    const head = await read(at, Math.min(size, at + 16));
    if (n === 0 && head[0] === 0x1a && head[1] === 0x45) return codecIn(await read(0, Math.min(size, 256 * 1024)));
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
    let length = view.getUint32(0);
    if (length === 1 && head.length >= 16) length = Number(view.getBigUint64(8));
    if (length === 0) length = size - at;
    if (ascii(head.subarray(4, 8)) === 'moov') return codecIn(await read(at, Math.min(size, at + Math.min(length, MOOV_READ))));
    if (length < 8) return null;
    at += length;
  }
  return null;
};

/** What the file behind `url` is, or that it cannot be read: a lost file and a format that cannot play look the same on the screen. */
const describeFile = async (url: string): Promise<string> => {
  try {
    const part = async (start: number, end: number) => {
      const r = await fetch(url, { headers: { Range: `bytes=${start}-${end - 1}` } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return { bytes: new Uint8Array(await r.arrayBuffer()), range: r.headers.get('content-range'), type: r.headers.get('content-type') };
    };
    const first = await part(0, 16);
    const size = Number(first.range?.split('/')[1]);
    const facts = [first.type || 'no type'];
    if (Number.isFinite(size)) {
      facts.push(`${(size / 1e6).toFixed(size < 1e7 ? 1 : 0)} MB`);
      facts.unshift((await readCodec(async (a, b) => (await part(a, b)).bytes, size)) ?? 'unknown codec');
    }
    return facts.join(', ');
  } catch (err) {
    return `the file itself could not be read (${err instanceof Error ? `${err.name}: ${err.message}` : String(err)})`;
  }
};

/** Not longer than this for the file to answer, ms: a drive that hangs is itself the answer. */
const FILE_WAIT = 4000;
const files = new Map<string, Promise<string>>();
const fileFacts = (url: string) => {
  let facts = files.get(url);
  if (!facts) {
    facts = Promise.race([describeFile(url), new Promise<string>((done) => setTimeout(() => done(`the file did not answer in ${secs(FILE_WAIT)}`), FILE_WAIT))]);
    files.set(url, facts);
  }
  return facts;
};

/* -------------------------------------------------------------- the lines */

/** No more lines than this about one file, so a bad one never fills the log. */
export const MOST_LINES = 12;
/** The same line about the same file again within this long, ms, is another view of it saying the same. */
const SAME_WITHIN = 10_000;
const lines = new Map<string, { count: number; last: Map<string, number>; queue: Promise<void> }>();

/** One line about the picture at `url`; `v` adds its size and where it was. */
export const noteVideo = (what: string, url: string, text: string, v?: HTMLVideoElement | null, log: (line: string) => void = logToBackend, now = Date.now()): void => {
  const kept = lines.get(url) ?? { count: 0, last: new Map<string, number>(), queue: Promise.resolve() };
  lines.set(url, kept);
  const same = text.replace(/[\d.]+/g, '#');
  if (kept.count >= MOST_LINES || now - (kept.last.get(same) ?? -Infinity) < SAME_WITHIN) return;
  kept.last.set(same, now);
  kept.count += 1;
  const last = kept.count === MOST_LINES ? ' No more is written about this file until it is opened again.' : '';
  const facts = v
    ? [
        v.videoWidth ? `${v.videoWidth}×${v.videoHeight}` : '',
        Number.isFinite(v.duration) ? `${v.duration.toFixed(1)} s long` : '',
        `at ${v.currentTime.toFixed(1)} s`,
        `ready ${v.readyState}, network ${v.networkState}`,
      ].filter(Boolean)
    : [];
  // In the order they happened, though the first waits for the file.
  kept.queue = kept.queue.then(async () => log(`Video: ${what}: ${text} (${[await fileFacts(url), ...facts].join(', ')}).${last}`)).catch(() => {});
};

const ERROR_NAMES: Record<number, string> = { 1: 'stopped', 2: 'reading the file failed', 3: 'decoding failed', 4: 'not supported or not readable' };

/** The line for a <video>'s `error`. */
export const videoErrorText = (error: { code: number; message?: string } | null): string =>
  error ? `error ${error.code}, ${ERROR_NAMES[error.code] ?? 'unknown'}${error.message ? `: ${error.message.replace(/blob:\S+/g, 'the file').slice(0, 160)}` : ''}` : 'an error without a reason';

/** A video kept with the project that could not be read from this computer's storage. */
export const noteVideoNotRead = (what: string, err: unknown): void =>
  logToBackend(`Video: ${what} (${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}).`);

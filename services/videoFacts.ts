import { readCodec } from './videoWatch.ts';

/*
 * What a video's headers say of how heavy it is to edit with: its size, and
 * how many frames lie between two key frames. A jump is decoded from the key
 * frame before it, so a file with one every ten seconds makes the playhead
 * wait, however small the picture. Only the headers are read, never the file.
 */

export interface VideoFacts {
  width: number;
  height: number;
  /** "H.264", "HEVC 10-bit"…; null when it is not known. */
  codec: string | null;
  /** The most frames from one key frame to the next; null when the headers do not say. */
  keyGap: number | null;
  /** It has clear parts (a WebM with alpha): a copy of it would lose them. */
  clear: boolean;
  /** False: the page was asked and cannot show it. Not said where it can, or where it did not answer. */
  plays?: boolean;
}

/** Codecs every page shows: one of these that did not open failed for another reason. */
const ALWAYS_PLAYS = /^(H\.264|VP8|VP9)$/;
/** Whether the page's own "no" to a file is about its format. */
export const formatAtFault = (codec: string | null) => !codec || !ALWAYS_PLAYS.test(codec);

type Box = { type: string; start: number; end: number };
const KIDS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl']);

const boxesIn = (view: DataView, from: number, to: number): Box[] => {
  const out: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    let length = view.getUint32(at);
    let head = 8;
    const type = String.fromCharCode(view.getUint8(at + 4), view.getUint8(at + 5), view.getUint8(at + 6), view.getUint8(at + 7));
    if (length === 1 && at + 16 <= to) {
      length = Number(view.getBigUint64(at + 8));
      head = 16;
    }
    if (length === 0) length = to - at;
    if (length < head) break;
    out.push({ type, start: at + head, end: Math.min(to, at + length) });
    at += length;
  }
  return out;
};
const find = (view: DataView, box: Box, ...path: string[]): Box | null => {
  let now: Box | null = box;
  for (const type of path) {
    if (!now || !(KIDS.has(now.type) || now.type === '')) return null;
    now = boxesIn(view, now.start, now.end).find((b) => b.type === type) ?? null;
  }
  return now;
};

/** The picture's size and its widest gap between key frames, from an MP4 or MOV's `moov` (its insides, without its own header). */
export const factsInMoov = (bytes: Uint8Array): Pick<VideoFacts, 'width' | 'height' | 'keyGap'> | null => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (const trak of boxesIn(view, 0, bytes.length).filter((b) => b.type === 'trak')) {
    const hdlr = find(view, trak, 'mdia', 'hdlr');
    if (!hdlr || hdlr.start + 12 > hdlr.end || view.getUint32(hdlr.start + 8) !== 0x76696465 /* vide */) continue;
    const stbl = find(view, trak, 'mdia', 'minf', 'stbl');
    const stsd = stbl && find(view, stbl, 'stsd');
    if (!stbl || !stsd || stsd.start + 8 + 36 > stsd.end) return null;
    const entry = stsd.start + 8;
    const width = view.getUint16(entry + 32);
    const height = view.getUint16(entry + 34);
    const stsz = find(view, stbl, 'stsz');
    const frames = stsz && stsz.start + 12 <= stsz.end ? view.getUint32(stsz.start + 8) : 0;
    const stss = find(view, stbl, 'stss');
    let keyGap: number | null = null;
    // In fragments the headers hold no frames: not known. No list of key frames: every one is.
    if (frames > 0 && !stss) keyGap = 1;
    else if (frames > 0 && stss) {
      const count = Math.min(view.getUint32(stss.start + 4), Math.floor((stss.end - stss.start - 8) / 4));
      let last = 1;
      let most = 0;
      for (let n = 0; n < count; n++) {
        const at = view.getUint32(stss.start + 8 + n * 4);
        most = Math.max(most, at - last);
        last = at;
      }
      keyGap = Math.max(most, frames + 1 - last);
    }
    return { width, height, keyGap };
  }
  return null;
};

type ReadPart = (start: number, end: number) => Promise<Uint8Array>;
/** At most this much of a file's `moov` is read: a day of video has less. */
const MOOV_MOST = 48 * 1024 * 1024;

/** Reads a video's facts from its headers, wherever they are in the file. Null width when it is none it knows. */
export const readVideoFacts = async (read: ReadPart, size: number): Promise<VideoFacts> => {
  const facts: VideoFacts = { width: 0, height: 0, codec: null, keyGap: null, clear: false };
  const head = await read(0, Math.min(size, 16));
  if (head[0] === 0x1a && head[1] === 0x45) {
    // WebM: its AlphaMode element, set to 1.
    const first = await read(0, Math.min(size, 256 * 1024));
    for (let i = 0; i + 3 < first.length; i++) if (first[i] === 0x53 && first[i + 1] === 0xc0 && first[i + 2] === 0x81 && first[i + 3] === 1) facts.clear = true;
    return { ...facts, codec: await readCodec(read, size) };
  }
  let at = 0;
  for (let n = 0; n < 64 && at + 8 <= size; n++) {
    const top = await read(at, Math.min(size, at + 16));
    const view = new DataView(top.buffer, top.byteOffset, top.byteLength);
    let length = view.getUint32(0);
    let skip = 8;
    if (length === 1 && top.length >= 16) {
      length = Number(view.getBigUint64(8));
      skip = 16;
    }
    if (length === 0) length = size - at;
    if (String.fromCharCode(...top.subarray(4, 8)) === 'moov') {
      const moov = factsInMoov(await read(at + skip, Math.min(size, at + Math.min(length, MOOV_MOST))));
      return { ...facts, ...moov, codec: await readCodec(read, size) };
    }
    if (length < 8) break;
    at += length;
  }
  return facts;
};

/** A jump past this many pixels to decode is felt: about a fifth of a second of work on an ordinary computer. */
const JUMP_PIXELS = 150e6;
/** Coded so that a jump in it costs several times as much, where the graphics card does not help. */
const SLOW_CODECS = /^(HEVC|AV1|Dolby|ProRes|DNx|H\.264 (10|4))/;

/**
 * Whether a video is worth a light copy to edit with: a picture over 1080p,
 * one with few key frames, or one in a codec slow to jump in. `facts` with no
 * key frames known goes by the size alone.
 */
export const needsLight = ({ width, height, codec, keyGap, clear, plays }: VideoFacts): boolean => {
  if (plays === false) return true;
  const short = Math.min(width, height);
  if (clear || short < 240) return false;
  if (short > 1080) return true;
  if (short >= 720 && codec && SLOW_CODECS.test(codec)) return true;
  return keyGap === null ? short >= 720 : keyGap * width * height > JUMP_PIXELS;
};

/** How many lines its shorter side has in the copy: 720, 540 in a long film so that it stays small, never more than it has (where that is known). */
export const lightSide = ({ width, height }: Pick<VideoFacts, 'width' | 'height'>, seconds: number): number => Math.min(Math.min(width, height) || Infinity, seconds > 30 * 60 ? 540 : 720);

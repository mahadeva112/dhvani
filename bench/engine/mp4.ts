/*
 * The frames of an H.264 MP4, from its headers: where each is in the file and
 * when it is shown. Only what a light copy needs (services/lightCopies.ts):
 * one picture track, no fragments.
 */
export interface Sample {
  offset: number;
  size: number;
  /** Shown at, seconds from the first frame shown. */
  at: number;
  /** How long it is shown, seconds. */
  long: number;
  key: boolean;
}
export interface Gop {
  /** Its samples in the order they are decoded, and when each of its frames is shown, in order. */
  samples: Sample[];
  shown: number[];
  from: number;
  to: number;
}
export interface PictureTrack {
  codec: string;
  description: Uint8Array;
  width: number;
  height: number;
  gops: Gop[];
  seconds: number;
  fps: number;
}
type Box = { type: string; start: number; end: number };
const boxes = (v: DataView, from: number, to: number) => {
  const out: Box[] = [];
  for (let at = from; at + 8 <= to; ) {
    let size = v.getUint32(at);
    let head = 8;
    if (size === 1) [size, head] = [Number(v.getBigUint64(at + 8)), 16];
    if (size === 0) size = to - at;
    if (size < head) break;
    out.push({ type: String.fromCharCode(v.getUint8(at + 4), v.getUint8(at + 5), v.getUint8(at + 6), v.getUint8(at + 7)), start: at + head, end: Math.min(to, at + size) });
    at += size;
  }
  return out;
};
const inside = (v: DataView, box: Box, ...path: string[]): Box | undefined => path.reduce<Box | undefined>((b, type) => b && boxes(v, b.start, b.end).find((x) => x.type === type), box);

export const readPictureTrack = async (file: Blob): Promise<PictureTrack> => {
  let moov: Uint8Array | null = null;
  for (let at = 0; at + 8 <= file.size && !moov; ) {
    const head = new DataView(await file.slice(at, at + 16).arrayBuffer());
    const size = head.getUint32(0) === 1 ? Number(head.getBigUint64(8)) : head.getUint32(0) || file.size - at;
    if (head.getUint32(4) === 0x6d6f6f76) moov = new Uint8Array(await file.slice(at, at + size).arrayBuffer());
    at += size;
  }
  if (!moov) throw new Error('No headers in this file.');
  const v = new DataView(moov.buffer);
  const all = boxes(v, 8, moov.length);
  const trak = all.filter((b) => b.type === 'trak').find((t) => v.getUint32(inside(v, t, 'mdia', 'hdlr')!.start + 8) === 0x76696465);
  if (!trak) throw new Error('No picture in this file.');
  const stbl = inside(v, trak, 'mdia', 'minf', 'stbl')!;
  const table = (type: string) => inside(v, stbl, type);
  const scale = v.getUint32(inside(v, trak, 'mdia', 'mdhd')!.start + (v.getUint8(inside(v, trak, 'mdia', 'mdhd')!.start) === 1 ? 20 : 12));
  const entry = table('stsd')!.start + 8;
  const avcC = boxes(v, entry + 86, entry + v.getUint32(entry)).find((b) => b.type === 'avcC');
  if (!avcC) throw new Error('Not H.264.');
  const description = moov.slice(avcC.start, avcC.end);
  const codec = `avc1.${[1, 2, 3].map((n) => description[n].toString(16).padStart(2, '0')).join('')}`;
  const stsz = table('stsz')!.start;
  const count = v.getUint32(stsz + 8);
  const one = v.getUint32(stsz + 4);
  const runs = (box: Box | undefined, read: (at: number) => number): number[] | null => {
    if (!box) return null;
    const out: number[] = [];
    for (let n = 0, at = box.start + 8; n < v.getUint32(box.start + 4); n++, at += 8) for (let k = 0; k < v.getUint32(at); k++) out.push(read(at + 4));
    return out;
  };
  const steps = runs(table('stts'), (at) => v.getUint32(at))!;
  const shifts = runs(table('ctts'), (at) => v.getInt32(at));
  const stss = table('stss');
  const keys = stss ? new Set(Array.from({ length: v.getUint32(stss.start + 4) }, (_, n) => v.getUint32(stss.start + 8 + n * 4) - 1)) : null;
  const co64 = table('co64');
  const stco = table('stco');
  const chunk = (n: number) => (co64 ? Number(v.getBigUint64(co64.start + 8 + n * 8)) : v.getUint32(stco!.start + 8 + n * 4));
  const chunks = v.getUint32((co64 ?? stco)!.start + 4);
  const stsc = table('stsc')!.start;
  const samples: (Sample & { t: number })[] = [];
  let dts = 0;
  for (let c = 0, run = 0; c < chunks && samples.length < count; c++) {
    while (run + 1 < v.getUint32(stsc + 4) && v.getUint32(stsc + 8 + (run + 1) * 12) <= c + 1) run += 1;
    let offset = chunk(c);
    for (let k = 0; k < v.getUint32(stsc + 8 + run * 12 + 4) && samples.length < count; k++) {
      const n = samples.length;
      const size = one || v.getUint32(stsz + 12 + n * 4);
      samples.push({ offset, size, t: dts + (shifts?.[n] ?? 0), at: 0, long: steps[n] / scale, key: keys?.has(n) ?? true });
      offset += size;
      dts += steps[n];
    }
  }
  const first = samples.reduce((a, s) => Math.min(a, s.t), Infinity);
  for (const s of samples) s.at = (s.t - first) / scale;
  const gops: Gop[] = [];
  for (const s of samples) {
    if (s.key || gops.length === 0) gops.push({ samples: [], shown: [], from: 0, to: 0 });
    gops[gops.length - 1].samples.push(s);
  }
  for (const g of gops) {
    const order = [...g.samples].sort((a, b) => a.at - b.at);
    g.shown = order.map((s) => s.at);
    g.from = order[0].at;
    g.to = order[order.length - 1].at + order[order.length - 1].long;
  }
  const seconds = gops[gops.length - 1].to;
  return { codec, description, width: v.getUint16(entry + 32), height: v.getUint16(entry + 34), gops, seconds, fps: samples.length / seconds };
};

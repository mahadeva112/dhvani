import { insertLength, videoInsertEnd, type VideoInsert } from './videoEdit.ts';
import { isHeavy, renderKey, renderState, v1Heavy, v1RenderKey, type ClipRender, type V1Parts, type V1Render } from './rendered.ts';

/*
 * The render cache (Resolve's): what is heavy to play is made into plain
 * files by itself while the user is not doing anything, and played from them.
 * Nothing of it goes into the project: no step to undo, nothing to save, and
 * the MP4 is always made from the originals. A red line on the ruler is a
 * heavy stretch still to be made, a blue one plays from its file. What the
 * user renders in place by hand (services/rendered.ts) stays as it was.
 */

export type CacheState = 'todo' | 'making' | 'ready';
export interface CacheSpan {
  id: string;
  start: number;
  end: number;
  state: CacheState;
  /** How far, while it is being made. */
  share?: number;
}
export type CacheJob = { id: string; start: number; end: number; clip?: VideoInsert };

/** V1 is made this much at a time: near the playhead first, and little is lost when the user comes back. */
export const STEP_SECONDS = 6;
/** A clip longer than this is left to Render in place by hand. */
const LONGEST_CLIP = 60;
/** How far from the playhead things are made. */
const AHEAD = 150;
const BEHIND = 20;

/** V1's heavy stretches inside its kept pieces, in steps. */
export const v1Steps = (pieces: { start: number; end: number; removed?: boolean }[], parts: Pick<V1Parts, 'looks' | 'fx'>): { start: number; end: number }[] => {
  const heavy = [...parts.looks, ...(parts.fx ?? [])].filter((l) => v1Heavy(l.start, l.end, { looks: parts.looks.filter((x) => x === l), fx: (parts.fx ?? []).filter((x) => x === l) }));
  const edges = heavy.map(({ start, end }) => ({ start, end })).sort((a, b) => a.start - b.start);
  const joined: { start: number; end: number }[] = [];
  for (const e of edges) {
    const last = joined[joined.length - 1];
    if (last && e.start <= last.end + 0.01) last.end = Math.max(last.end, e.end);
    else joined.push({ ...e });
  }
  const out: { start: number; end: number }[] = [];
  for (const p of pieces) {
    if (p.removed) continue;
    for (const h of joined) {
      const start = Math.max(p.start, h.start);
      const end = Math.min(p.end, h.end);
      if (end - start < 0.2) continue;
      const n = Math.max(1, Math.round((end - start) / STEP_SECONDS));
      for (let k = 0; k < n; k++) out.push({ start: round(start + ((end - start) * k) / n), end: round(start + ((end - start) * (k + 1)) / n) });
    }
  }
  return out;
};
const round = (v: number) => Math.round(v * 1000) / 1000;

/** A long description as a short name (cyrb53): one with a picture in it runs to megabytes. */
const named = (text: string) => {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36) + text.length.toString(36);
};
export const v1CacheId = (span: { start: number; end: number }, parts: V1Parts, video: string) => `v1|${span.start}-${span.end}|${named(video + v1RenderKey(span.start, span.end, parts))}`;
export const clipCacheId = (clip: VideoInsert) => `clip|${named(renderKey(clip))}`;

/** What is heavy on the timeline, each with its id in the cache; what the user has rendered by hand is not in it. */
export const cacheJobs = (clips: VideoInsert[], limit: number, pieces: { start: number; end: number; removed?: boolean }[], parts: V1Parts, video: string, byHand: { start: number; end: number }[]): CacheJob[] => [
  ...v1Steps(pieces, parts)
    .filter((s) => !byHand.some((r) => r.start <= s.start + 0.02 && r.end >= s.end - 0.02))
    .map((s) => ({ id: v1CacheId(s, parts, video), ...s })),
  ...clips
    .filter((c) => !c.off && isHeavy(c) && renderState(c) !== 'ready' && insertLength(c) <= LONGEST_CLIP)
    .map((c) => ({ id: clipCacheId(c), start: c.start, end: videoInsertEnd(c, limit), clip: c })),
];

/** The one to make next: under the playhead, else the first after it, else the last before it; none far from it. */
export const nextJob = (jobs: CacheJob[], t: number, has: (id: string) => boolean): CacheJob | null => {
  let best: CacheJob | null = null;
  let least = Infinity;
  for (const job of jobs) {
    if (has(job.id)) continue;
    const away = t >= job.start && t < job.end ? 0 : job.start >= t ? job.start - t : (t - job.end) * 4 + 30;
    if (job.start - t > AHEAD || t - job.end > BEHIND) continue;
    if (away < least) {
      least = away;
      best = job;
    }
  }
  return best;
};

/** The files made, the ones used longest ago let go first when they grow past `most` bytes. */
export class RenderFiles<T extends { file: Blob }> {
  private files = new Map<string, T>();
  private most: number;
  constructor(most: number) {
    this.most = most;
  }
  has = (id: string) => this.files.has(id);
  /** Gives it, and counts it as used now. */
  get(id: string): T | undefined {
    const file = this.files.get(id);
    if (file) {
      this.files.delete(id);
      this.files.set(id, file);
    }
    return file;
  }
  set(id: string, file: T) {
    this.files.delete(id);
    this.files.set(id, file);
    let bytes = 0;
    for (const f of this.files.values()) bytes += f.file.size;
    for (const [old, f] of this.files) {
      if (bytes <= this.most || old === id) break;
      bytes -= f.file.size;
      this.files.delete(old);
    }
  }
  get size() {
    return this.files.size;
  }
}
export type CacheFile = ClipRender | V1Render;
/** One for the app: a project opened again in the same run has its files still. */
export const cacheFiles = new RenderFiles<CacheFile>(1.5 * 1024 ** 3);

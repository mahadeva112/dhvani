import type { BatchJob } from '../types.ts';
import { cleanKeys, clipCrop, clipOpacity, mainKeys, mainTransform, normalizeVideoMix, withTransition, type TransitionKind } from './videoEdit.ts';
import { normalizeFrame } from './videoFrame.ts';

export const videoState = (job: BatchJob) => ({
  projectId: job.id,
  trim: job.videoTrim ?? null,
  frame: normalizeFrame(job.videoFrame),
  mix: normalizeVideoMix(job.videoMix),
  // A picture behind V1's green screen can be megabytes: only that there is one.
  transform: { ...mainTransform(job.videoTransform), fx: mainTransform(job.videoTransform).fx?.map((e) => (e.bg?.image ? { ...e, bg: { image: '(a picture)' } } : e)), keys: mainKeys(job.videoTransform) },
  inserts: (job.videoInserts ?? []).map(({file,...clip}) => ({...clip, fileName:file.name})),
  looks: job.videoLooks ?? [],
});

type Insert = NonNullable<BatchJob['videoInserts']>[number];
export interface TimelineChange {
  trim?: BatchJob['videoTrim'];
  frame?: BatchJob['videoFrame'];
  mix?: BatchJob['videoMix'];
  transform?: BatchJob['videoTransform'];
  insert?: Pick<Insert,'id'|'transform'|'crop'|'opacity'|'keys'> & { transition?: TransitionKind | null; seconds?: number };
}

/** Appearance edits leave all linked audio, clip IDs, timing and File objects intact. */
export function timelinePatch(job:BatchJob, edit:TimelineChange): Partial<BatchJob> {
  const patch:Partial<BatchJob> = {};
  if (edit.trim !== undefined) {
    const t = edit.trim;
    if (t && (!Number.isFinite(t.start) || !Number.isFinite(t.end) || t.start < 0 || t.end-t.start < 1))
      throw Error('A project trim must keep at least one second.');
    // V1's cut points and cut-out pieces stay unless the change gives its own pieces.
    const had = job.videoTrim;
    patch.videoTrim = t ? {
      start:t.start, end:t.end,
      ...(had?.splits?.length && { splits:had.splits }),
      ...(Array.isArray(t.removed) ? { removed:t.removed } : had?.removed?.length ? { removed:had.removed } : {}),
    } : null;
  }
  if (edit.frame !== undefined) patch.videoFrame = edit.frame ? normalizeFrame({...job.videoFrame,...edit.frame}) : null;
  if (edit.mix !== undefined) patch.videoMix = edit.mix ? normalizeVideoMix({...job.videoMix,...edit.mix}) : null;
  if (edit.transform !== undefined) {
    const raw = {...job.videoTransform,...edit.transform};
    patch.videoTransform = edit.transform ? {...mainTransform(raw), keys:mainKeys(raw)} : null;
  }
  const change = edit.insert;
  if (change) {
    if (!job.videoInserts?.some(c=>c.id===change.id)) throw Error('Unknown video clip. Read the timeline first.');
    patch.videoInserts = job.videoInserts.map(clip=>{
      if (clip.id !== change.id) return clip;
      const next = {...clip};
      if (change.transform) next.transform = mainTransform({...clip.transform,...change.transform});
      if (change.crop) next.crop = clipCrop({crop:{...clip.crop,...change.crop}});
      if (change.opacity !== undefined) next.opacity = clipOpacity(change);
      if (change.keys !== undefined) next.keys = cleanKeys(change.keys);
      if (change.transition === undefined) return next;
      return withTransition({...next,dissolve:change.seconds},change.transition,change.seconds);
    });
  }
  if (!Object.keys(patch).length) throw Error('Supply a timeline change.');
  return patch;
}

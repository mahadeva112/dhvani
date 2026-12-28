import type { BatchJob } from '../types.ts';
import { cleanKeys, clipCrop, clipOpacity, mainKeys, mainTransform, duckedTracks, normalizeVideoMix, withJoin, withTransition, type TransitionKind } from './videoEdit.ts';
import type { Join } from './joins.ts';
import { normalizeFrame } from './videoFrame.ts';
import { cleanEffects, effectSaid } from './videoEffects.ts';

export const videoState = (job: BatchJob) => ({
  projectId: job.id,
  trim: job.videoTrim ?? null,
  frame: normalizeFrame(job.videoFrame),
  mix: mixState(job.videoMix),
  // A picture behind V1's green screen can be megabytes: only that there is one.
  transform: { ...mainTransform(job.videoTransform), fx: mainTransform(job.videoTransform).fx?.map((e) => ({ ...e, ...(e.bg?.image && { bg: { image: '(a picture)' } }), ...(e.effects && { effects: e.effects.map(effectSaid) }) })), keys: mainKeys(job.videoTransform) },
  inserts: (job.videoInserts ?? []).map(({file,...clip}) => ({...clip, fileName:file.name, ...(clip.join && {join: {made: clip.join.made.name, p: clip.join.p ?? {}}}), ...(cleanEffects(clip.effects) && {effects: cleanEffects(clip.effects)!.map(effectSaid)})})),
  looks: job.videoLooks ?? [],
});

/** The dip is each track's own switch; an AI app is told, and sets, one for both. */
const mixState = (mix: BatchJob['videoMix']) => {
  const own = normalizeVideoMix(mix);
  return { ...own, duck: duckedTracks(own).length > 0 };
};
const editedMix = (had: BatchJob['videoMix'], change: NonNullable<BatchJob['videoMix']>) => {
  const { duck, duckDb, ...rest } = change;
  const mix = normalizeVideoMix({ ...normalizeVideoMix(had), ...rest, ...(duckDb !== undefined && { duckDb }) });
  if (duck === undefined && duckDb === undefined) return mix;
  const own = (track: 'original' | 'music') => ({ ...mix.sound?.[track], ...(duck !== undefined && { duck }), ...(duckDb !== undefined && { duckDb }) });
  return normalizeVideoMix({ ...mix, sound: { ...mix.sound, original: own('original'), music: own('music') } });
};

type Insert = NonNullable<BatchJob['videoInserts']>[number];
export interface TimelineChange {
  trim?: BatchJob['videoTrim'];
  frame?: BatchJob['videoFrame'];
  mix?: BatchJob['videoMix'];
  transform?: BatchJob['videoTransform'];
  insert?: Pick<Insert,'id'|'transform'|'crop'|'opacity'|'keys'> & { transition?: TransitionKind | null; seconds?: number; /** With `transition` "made": the transition itself. */ join?: Join };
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
  if (edit.mix !== undefined) patch.videoMix = edit.mix ? editedMix(job.videoMix, edit.mix) : null;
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
      if (change.transition === 'made') {
        if (!change.join) throw Error('transition "made" needs made: the name of one drawn from both pictures.');
        return withJoin(next, change.join, change.seconds);
      }
      return withTransition({...next,dissolve:change.seconds},change.transition,change.seconds);
    });
  }
  if (!Object.keys(patch).length) throw Error('Supply a timeline change.');
  return patch;
}

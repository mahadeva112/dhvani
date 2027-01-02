import type { BatchJob } from '../types';
import type { AudioTrack, SyncEdits } from './syncEditModel.ts';
import { isAudioClip } from './syncEditModel.ts';

/*
 * Several timelines in one project (Video edit): the same dub cut and dressed
 * in more than one way, a full video and a reel of it. The one open lives in
 * the project's own fields, so everything else (preview, exports, Undo) works
 * on it as always; the others wait in `videoTimelines` with their fields.
 * The dub, its lines' places, its captions' words and the Media bin are the
 * project's, the same in every timeline.
 */

/** What makes a timeline: the picture's edit, its sound mix and how captions look. */
export const TIMELINE_FIELDS = ['videoTrim', 'leadIn', 'videoInserts', 'videoTracks', 'videoMix', 'videoTexts', 'videoFrame', 'videoLooks', 'videoCutFx', 'videoTransform', 'videoFormat', 'endSlide', 'captionStyle', 'captionCues'] as const satisfies readonly (keyof BatchJob)[];
/** What a new, empty timeline starts with from the one it was made in. */
const KEPT = new Set<string>(['leadIn', 'videoMix', 'captionStyle', 'captionCues']);

export type TimelineFields = Partial<Pick<BatchJob, (typeof TIMELINE_FIELDS)[number]>> & {
  /** The added sounds: their clips and tracks. */
  sounds?: SyncEdits | null;
  tracks?: AudioTrack[] | null;
};
export interface TimelineSlot {
  id: string;
  name: string;
  /** Null for the one that is open: its fields are the project's own. */
  held: TimelineFields | null;
  /** Made of clips picked on another, and played there by one clip (services/nested.ts). */
  nest?: boolean;
  /** The timeline it was last opened from. */
  from?: string;
  /** Made by Story from raw footage: its parts, and how it was drafted (services/story.ts). */
  story?: import('./story.ts').StoryDraft;
}
export interface VideoTimelines {
  current: string;
  list: TimelineSlot[];
}
type Job = Pick<BatchJob, (typeof TIMELINE_FIELDS)[number] | 'syncEdits' | 'syncAudioTracks' | 'videoTimelines'>;

/** The original's background under the dub (Keep background) belongs to the dub, not to a timeline (services/backgroundStems.ts). */
const isBackground = (track: string | undefined) => track === 'background';
const ownSound = (key: string, edits: SyncEdits) => isAudioClip(key) && !isBackground(edits[key]?.audio?.track);

/** The project's timelines: one, under `name`, until another is made. */
export const timelinesOf = (job: Pick<BatchJob, 'videoTimelines'>, name: string): VideoTimelines => {
  const kept = job.videoTimelines;
  if (kept?.list?.length && kept.list.some((t) => t.id === kept.current)) return kept;
  return { current: 'main', list: [{ id: 'main', name, held: null }] };
};

const fieldsOf = (job: Job): TimelineFields => {
  const edits = job.syncEdits ?? {};
  return {
    ...Object.fromEntries(TIMELINE_FIELDS.map((f) => [f, job[f] ?? null])),
    sounds: Object.fromEntries(Object.entries(edits).filter(([key]) => ownSound(key, edits))),
    tracks: (job.syncAudioTracks ?? []).filter((t) => !isBackground(t.id)),
  };
};
/** The project with these fields as its own; the dub's lines and the background stay as they are. */
const withFields = (job: Job, fields: TimelineFields): Partial<BatchJob> => {
  const { sounds, tracks, ...rest } = fields;
  const now = job.syncEdits ?? {};
  const edits: SyncEdits = { ...Object.fromEntries(Object.entries(now).filter(([key]) => !ownSound(key, now))), ...sounds };
  const all = [...(job.syncAudioTracks ?? []).filter((t) => isBackground(t.id)), ...(tracks ?? [])];
  return {
    ...(Object.fromEntries(TIMELINE_FIELDS.map((f) => [f, rest[f] ?? null])) as Partial<BatchJob>),
    syncEdits: Object.keys(edits).length > 0 ? edits : null,
    syncAudioTracks: all.length > 0 ? all : null,
  };
};

export const switchTimeline = (job: Job, name: string, id: string): Partial<BatchJob> => {
  const { current, list } = timelinesOf(job, name);
  const to = list.find((t) => t.id === id);
  if (!to?.held || id === current) return {};
  const mine = fieldsOf(job);
  return {
    ...withFields(job, to.held),
    videoTimelines: { current: id, list: list.map((t) => (t.id === id ? { ...t, held: null } : t.id === current ? { ...t, held: mine } : t)) },
  };
};

/** A new timeline, opened: empty, a copy of the open one, or with what `fields` puts in an empty one. */
export const addTimeline = (job: Job, name: string, made: { id: string; name: string; copy?: boolean; fields?: TimelineFields }): Partial<BatchJob> => {
  const { current, list } = timelinesOf(job, name);
  const mine = fieldsOf(job);
  const start: TimelineFields = made.copy
    ? mine
    : { ...(Object.fromEntries(Object.entries(mine).filter(([f]) => KEPT.has(f))) as TimelineFields), ...made.fields };
  const at = list.findIndex((t) => t.id === current);
  const next = list.map((t) => (t.id === current ? { ...t, held: mine } : t));
  next.splice(at + 1, 0, { id: made.id, name: made.name, held: null });
  return { ...withFields(job, start), videoTimelines: { current: made.id, list: next } };
};

export const renameTimeline = (job: Job, name: string, id: string, to: string): Partial<BatchJob> => {
  const all = timelinesOf(job, name);
  const clean = to.trim().slice(0, 80);
  return clean ? { videoTimelines: { ...all, list: all.list.map((t) => (t.id === id ? { ...t, name: clean } : t)) } } : {};
};

/** The open timeline taken away; the one before it opens. The last one stays. */
export const removeTimeline = (job: Job, name: string): Partial<BatchJob> => {
  const { current, list } = timelinesOf(job, name);
  const at = list.findIndex((t) => t.id === current);
  const to = list[at - 1] ?? list[at + 1];
  if (!to?.held) return {};
  return { ...withFields(job, to.held), videoTimelines: { current: to.id, list: list.filter((t) => t.id !== current).map((t) => (t.id === to.id ? { ...t, held: null } : t)) } };
};

/** "Name 2", "Name 3": the first not taken. */
export const freeName = (list: { name: string }[], base: string) => {
  const stem = base.replace(/ \d+$/, '');
  for (let n = 2; ; n++) if (!list.some((t) => t.name === `${stem} ${n}`)) return `${stem} ${n}`;
};

import type { BatchJob } from '../types';
import { audioParts, type AudioFileInfo, type AudioFileRecord, type SyncEdits } from './syncEditModel.ts';
import { textFrom, type TextItem } from './textOverlay.ts';
import { mediaKey, type MediaItem } from './videoEdit.ts';
import { TIMELINE_FIELDS, switchTimeline, timelinesOf, type TimelineFields, type TimelineSlot } from './timelines.ts';
import { updateVideoInserts, videoInsertClipKey } from './videoInsertAudio.ts';
import { underTrackLine } from './volumeLine.ts';
import { freeVideoTrack, insertFrom, insertLength, insertSpeed, insertTrack, trimVideoInsert, videoInsertEnd, videoTimelineEnd, type VideoInsert } from './videoEdit.ts';

/*
 * A timeline inside a timeline (Resolve's nested timeline): the picked clips
 * and texts put on a timeline of their own, and one clip in their place that
 * plays it. The timeline is one of the project's (services/timelines.ts), so
 * opened it has the whole editor. The clip plays a see-through file made of
 * it (services/nestMake.ts), so everything a clip can have (trims, speed,
 * colour, keyframes) works on all of it at once; the file is made again when
 * what is inside changes.
 */

/** What of a timeline a clip plays. */
export interface NestRef {
  /** The timeline it is (TimelineSlot.id). */
  id: string;
  /** What was in it when the clip's file was made. */
  key: string;
}
type NestJob = Pick<BatchJob, (typeof TIMELINE_FIELDS)[number] | 'syncEdits' | 'syncAudioTracks' | 'syncAudioFiles' | 'syncLockedLanes' | 'videoTimelines' | 'videoMedia'>;

const ms = (v: number) => Math.round(v * 1000) / 1000;
const slotOf = (job: Pick<BatchJob, 'videoTimelines'>, id: string): TimelineSlot | undefined => job.videoTimelines?.list.find((t) => t.id === id);

/** From where to where a timeline has a picture, or null with nothing on it. */
export const contentSpan = (fields: TimelineFields): { start: number; end: number } | null => {
  const clips = fields.videoInserts ?? [];
  const spans = [...clips.map((c) => ({ start: c.start, end: videoInsertEnd(c, Infinity) })), ...(fields.videoTexts ?? []).map(({ start, end }) => ({ start, end }))];
  return spans.length ? { start: ms(Math.min(...spans.map((s) => s.start))), end: ms(Math.max(...spans.map((s) => s.end))) } : null;
};

/** What a timeline shows and sounds like, as one string: another, and the clips that play it are out of date. Times are from its own start, so moving all of it changes nothing. */
export const nestKey = (fields: TimelineFields): string => {
  const from = contentSpan(fields)?.start ?? 0;
  const at = (t: number) => ms(t - from);
  return JSON.stringify([
    (fields.videoInserts ?? []).map(({ file, start, rendered: _r, takes: _t, nest, ...c }) => [file.name, file.size, at(start), nest?.key, c]),
    (fields.videoTexts ?? []).map((t) => ({ ...t, start: at(t.start), end: at(t.end) })),
    (fields.videoLooks ?? []).map((l) => ({ ...l, start: at(l.start), end: at(l.end) })),
    fields.videoTracks?.hidden ?? [],
    Object.entries(fields.sounds ?? {}).map(([k, e]) => [k, e.audio, e.parts.map((p) => ({ ...p, start: at(p.start) }))]),
    (fields.tracks ?? []).map((t) => [t.id, t.gainDb, Boolean(t.muted)]),
  ]);
};

/** A timeline's clips, texts, looks and sounds all moved `by` seconds. */
export const shiftFields = (fields: TimelineFields, by: number): TimelineFields => {
  if (Math.abs(by) < 1e-4) return fields;
  const span = <T extends { start: number; end: number }>(x: T): T => ({ ...x, start: ms(x.start + by), end: ms(x.end + by) });
  return {
    ...fields,
    ...(fields.videoInserts && { videoInserts: fields.videoInserts.map((c) => ({ ...c, start: ms(c.start + by) })) }),
    ...(fields.videoTexts && { videoTexts: fields.videoTexts.map(span) }),
    ...(fields.videoLooks && { videoLooks: fields.videoLooks.map(span) }),
    ...(fields.sounds && { sounds: Object.fromEntries(Object.entries(fields.sounds).map(([k, e]) => [k, { ...e, parts: e.parts.map((p) => ({ ...p, start: ms(p.start + by) })) }])) as SyncEdits }),
  };
};

/** The timeline the picked clips and texts would make; null with nothing to put in it. */
export const fieldsFor = (job: NestJob, clipIds: ReadonlySet<string>, textIds: ReadonlySet<string>): TimelineFields | null => {
  const clips = (job.videoInserts ?? []).filter((c) => clipIds.has(c.id));
  const texts = (job.videoTexts ?? []).filter((t) => textIds.has(t.id));
  if (!clips.length && !texts.length) return null;
  const sounds = Object.fromEntries(clips.flatMap((c) => {
    const key = videoInsertClipKey(c.id);
    const edit = job.syncEdits?.[key];
    return edit && !c.detached ? [[key, edit]] : [];
  }));
  const used = new Set(Object.values(sounds).map((e) => e.audio?.track));
  // Its lowest video track is V2: nothing is left empty under it.
  const low = Math.min(...clips.map(insertTrack), Infinity);
  return {
    // A transition into the first clip came from one that stays outside.
    videoInserts: clips.map((c) => ({ ...c, track: insertTrack(c) - (Number.isFinite(low) ? low - 2 : 0), compound: undefined, rendered: undefined })),
    videoTexts: texts.length ? texts : null,
    videoTracks: { v1Off: true, ...(clips.length && { count: Math.max(...clips.map(insertTrack)) - low + 1 }) },
    videoFrame: job.videoFrame ?? null,
    videoMix: job.videoMix ?? null,
    captionStyle: job.captionStyle ?? null,
    sounds,
    tracks: (job.syncAudioTracks ?? []).filter((t) => used.has(t.id)),
  };
};

/** The file a timeline was made into, and what was in it. */
export interface NestMade {
  file: File;
  /** From its first picture to its last. */
  start: number;
  end: number;
  key: string;
  sound: AudioFileRecord | null;
  /** It in the Media bin, to be put on the timeline again. */
  media?: MediaItem;
}

/**
 * The picked clips and texts gone onto a timeline of their own, `made` as a
 * clip in their place, on the lowest track there with room. One step.
 */
export const nestPicked = (job: NestJob, first: string, limit: number, { id, name, clipId, clipIds, textIds, made }: { id: string; name: string; clipId: string; clipIds: ReadonlySet<string>; textIds: ReadonlySet<string>; made: NestMade }): Partial<BatchJob> => {
  const fields = fieldsFor(job, clipIds, textIds);
  if (!fields) return {};
  const picked = (job.videoInserts ?? []).filter((c) => clipIds.has(c.id));
  const rest = (job.videoInserts ?? []).filter((c) => !clipIds.has(c.id));
  const low = picked.length ? Math.min(...picked.map(insertTrack)) : 2;
  const fresh: VideoInsert = { id: clipId, file: made.file, duration: ms(made.end - made.start), start: made.start, from: 0, length: ms(made.end - made.start), nest: { id, key: made.key } };
  const clips = [...rest, { ...fresh, track: freeVideoTrack({ ...fresh, track: low }, rest, Infinity, low, job.videoTracks?.locked) }];
  const { current, list } = timelinesOf(job, first);
  const at = list.findIndex((t) => t.id === current);
  const slots = [...list];
  slots.splice(at + 1, 0, { id, name, held: fields, nest: true });
  const texts = (job.videoTexts ?? []).filter((t) => !textIds.has(t.id));
  return {
    ...updateVideoInserts(job as Parameters<typeof updateVideoInserts>[0], clips, videoTimelineEnd(clips, limit), made.sound ? [{ ...made.sound, id: clipId }] : [], { linked: true }),
    ...(textIds.size > 0 && { videoTexts: texts.length ? texts : null }),
    ...(made.media && { videoMedia: [...(job.videoMedia ?? []), made.media] }),
    videoTimelines: { current, list: slots },
  };
};

/** Where a nested clip's timeline would start for the frame at the clip's start to be the one it plays there. */
const startFor = (clip: VideoInsert) => clip.start - insertFrom(clip) / insertSpeed(clip);

/** The timeline a clip plays, opened: moved to where the clip is now, so the dub under it is the dub it is seen with. */
export const openNested = (job: NestJob, first: string, clipId: string): Partial<BatchJob> => {
  const clip = (job.videoInserts ?? []).find((c) => c.id === clipId);
  const slot = clip?.nest && slotOf(job, clip.nest.id);
  if (!clip || !slot?.held) return {};
  const span = contentSpan(slot.held);
  // Never before the start of everything.
  const to = Math.max(0, startFor(clip));
  const held = span ? shiftFields(slot.held, to - span.start) : slot.held;
  const { current } = timelinesOf(job, first);
  const ready = { ...job, videoTimelines: { ...job.videoTimelines!, list: job.videoTimelines!.list.map((t) => (t.id === slot.id ? { ...t, held, from: current } : t)) } };
  return switchTimeline(ready, first, slot.id);
};

/** The timeline a nested one was opened from (else the first that plays it): where Back goes. */
export const outerOf = (job: Pick<BatchJob, 'videoTimelines'>): TimelineSlot | null => {
  const all = job.videoTimelines;
  const open = all?.list.find((t) => t.id === all.current);
  if (!all || !open?.nest) return null;
  return all.list.find((t) => t.id === open.from && t.held) ?? all.list.find((t) => t.held?.videoInserts?.some((c) => c.nest?.id === open.id)) ?? all.list.find((t) => !t.nest && t.held) ?? null;
};

/** The clips on the open timeline whose own timeline has changed since their file was made. */
export const oldNests = (job: Pick<BatchJob, 'videoInserts' | 'videoTimelines'>): { clip: VideoInsert; slot: TimelineSlot }[] =>
  (job.videoInserts ?? []).flatMap((clip) => {
    const slot = clip.nest && slotOf(job, clip.nest.id);
    return slot?.held && contentSpan(slot.held) && nestKey(slot.held) !== clip.nest!.key ? [{ clip, slot }] : [];
  });

/** A nested clip with its file made again. It keeps its place and length; one that played all of it goes on doing so. */
export const nestAgain = (job: NestJob, clipId: string, freshId: string, limit: number, made: NestMade): Partial<BatchJob> => {
  const clips = job.videoInserts ?? [];
  const clip = clips.find((c) => c.id === clipId);
  if (!clip?.nest) return {};
  const long = ms(made.end - made.start);
  const speed = insertSpeed(clip);
  const whole = insertFrom(clip) < 0.02 && insertLength(clip) * speed > clip.duration - 0.05;
  const from = Math.min(insertFrom(clip), Math.max(0, long - 0.1));
  const { rendered: _r, ...kept } = clip;
  let next: VideoInsert = { ...kept, id: freshId, file: made.file, duration: long, from: ms(from), length: ms(whole ? long / speed : Math.min(insertLength(clip), (long - from) / speed)), nest: { ...clip.nest, key: made.key } };
  // Longer than it was: only as far as the next clip on its track.
  const after = clips.filter((c) => c.id !== clipId && insertTrack(c) === insertTrack(clip) && c.start >= clip.start - 1e-6).reduce((end, c) => Math.min(end, c.start), Infinity);
  if (videoInsertEnd(next, Infinity) > after) next = { ...next, length: ms(after - next.start) };
  // How loud it was made, and whether it was muted, stay.
  const was = job.syncEdits?.[videoInsertClipKey(clipId)];
  const list = clips.map((c) => (c.id === clipId ? next : c));
  const out = updateVideoInserts(job as Parameters<typeof updateVideoInserts>[0], list, videoTimelineEnd(list, limit), made.sound && !clip.detached ? [{ ...made.sound, id: freshId }] : [], { linked: true });
  const key = videoInsertClipKey(freshId);
  const now = out.syncEdits?.[key];
  if (was?.parts[0] && now?.parts[0]) out.syncEdits = { ...out.syncEdits, [key]: { ...now, parts: now.parts.map((p) => ({ ...p, gainDb: was.parts[0].gainDb, muted: was.parts[0].muted })) } };
  // The one in the bin is the new one too.
  if (made.media && job.videoMedia) out.videoMedia = job.videoMedia.map((m) => (mediaKey(m.file) === mediaKey(clip.file) ? { ...made.media!, id: m.id, name: m.name, ...(m.bin && { bin: m.bin }) } : m));
  return out;
};

/** What a nested clip shows, as clips and texts at their places on the timeline it is on, trimmed as it is. Its speed, colour and keyframes are its own and are not on them. */
export const insideOf = (job: Pick<BatchJob, 'videoTimelines'>, clip: VideoInsert): { clips: VideoInsert[]; texts: TextItem[]; sounds: SyncEdits; tracks: NonNullable<TimelineFields['tracks']> } | null => {
  const slot = clip.nest && slotOf(job, clip.nest.id);
  const span = slot?.held && contentSpan(slot.held);
  if (!slot?.held || !span) return null;
  const held = shiftFields(slot.held, startFor({ ...clip, speed: undefined }) - span.start);
  const [a, b] = [clip.start, videoInsertEnd(clip, Infinity)];
  const base = insertTrack(clip) - 2;
  const hidden = new Set(held.videoTracks?.hidden ?? []);
  const clips = (held.videoInserts ?? []).flatMap((c) => {
    if (hidden.has(insertTrack(c)) || c.start >= b - 0.05 || videoInsertEnd(c, Infinity) <= a + 0.05) return [];
    let x = c;
    if (x.start < a - 1e-4) x = trimVideoInsert(x, 'start', a, [], Infinity);
    if (videoInsertEnd(x, Infinity) > b + 1e-4) x = trimVideoInsert(x, 'end', b, [], Infinity);
    return [{ ...x, track: insertTrack(x) + base }];
  });
  const kept = new Set(clips.map((c) => videoInsertClipKey(c.id)));
  const texts = (held.videoTexts ?? []).filter((t) => t.start < b - 0.05 && t.end > a + 0.05).map((t) => ({ ...textFrom(t, ms(Math.max(a, t.start))), end: ms(Math.min(b, t.end)) }));
  const sounds = Object.fromEntries(Object.entries(held.sounds ?? {}).filter(([k]) => kept.has(k)));
  const used = new Set(Object.values(sounds).map((e) => e.audio?.track));
  return { clips, texts, sounds, tracks: (held.tracks ?? []).filter((t) => used.has(t.id)) };
};

/** A clip's own sound under the key `to`, cut to the clip as it is now. */
const soundIn = (edit: SyncEdits[string], clip: VideoInsert, to: string, track: string, extraDb = 0, muted = false): SyncEdits[string] | null => {
  const [a, b] = [clip.start, videoInsertEnd(clip, Infinity)];
  const parts = edit.parts.flatMap((p, n) => {
    const end = p.start + (p.to - p.from) / p.rate;
    const [s, e] = [Math.max(a, p.start), Math.min(b, end)];
    return e - s > 0.02 ? [{ ...p, id: `${to}#${n}`, start: ms(s), from: p.from + (s - p.start) * p.rate, to: p.to - (end - e) * p.rate, gainDb: p.gainDb + extraDb, muted: p.muted || muted }] : [];
  });
  return parts.length ? { ...edit, audio: { ...edit.audio!, track }, parts } : null;
};

/** A nested clip taken apart: its clips, texts and sounds back on this timeline. Its timeline goes too when nothing else plays it. Null when another clip is in the way. */
export const takeApart = (job: NestJob, clipId: string, limit: number, newId: () => string): Partial<BatchJob> | null => {
  const clip = (job.videoInserts ?? []).find((c) => c.id === clipId);
  const inside = clip && insideOf(job, clip);
  if (!clip || !inside) return null;
  const rest = (job.videoInserts ?? []).filter((c) => c.id !== clipId);
  // Played by another clip too, or here already: ids of their own.
  const elsewhere = new Set([...rest.map((c) => c.id), ...(job.videoTexts ?? []).map((t) => t.id)]);
  const others = (job.videoTimelines?.list ?? []).some((t) => t.held?.videoInserts?.some((c) => c.nest?.id === clip.nest!.id)) || rest.some((c) => c.nest?.id === clip.nest!.id);
  const ids = new Map([...inside.clips, ...inside.texts].map(({ id }) => [id, others || elsewhere.has(id) ? newId() : id]));
  let clips = rest;
  for (const c of [...inside.clips].sort((x, y) => insertTrack(x) - insertTrack(y) || x.start - y.start)) {
    const own = { ...c, id: ids.get(c.id)! };
    clips = [...clips, { ...own, track: freeVideoTrack(own, clips, Infinity, insertTrack(own), job.videoTracks?.locked) }];
  }
  const out = updateVideoInserts(job as Parameters<typeof updateVideoInserts>[0], clips, videoTimelineEnd(clips, limit), [], { linked: true });
  const trackIds = new Map(inside.tracks.map((t) => [t.id, (out.syncAudioTracks ?? job.syncAudioTracks ?? []).some((x) => x.id === t.id) ? newId() : t.id]));
  const edits: SyncEdits = { ...(('syncEdits' in out ? out.syncEdits : job.syncEdits) ?? {}) };
  for (const [key, edit] of Object.entries(inside.sounds)) {
    const was = inside.clips.find((c) => videoInsertClipKey(c.id) === key)!;
    const to = videoInsertClipKey(ids.get(was.id)!);
    const own = soundIn(edit, was, to, trackIds.get(edit.audio!.track)!);
    if (own) edits[to] = own;
  }
  const tracks = [...(('syncAudioTracks' in out ? out.syncAudioTracks : job.syncAudioTracks) ?? []), ...inside.tracks.map((t) => ({ ...t, id: trackIds.get(t.id)!, ...(t.videoInsertId && ids.has(t.videoInsertId) && { videoInsertId: ids.get(t.videoInsertId)! }) }))];
  return {
    ...out,
    syncEdits: Object.keys(edits).length ? edits : null,
    syncAudioTracks: tracks.length ? tracks : null,
    ...(inside.texts.length > 0 && { videoTexts: [...(job.videoTexts ?? []), ...inside.texts.map((t) => ({ ...t, id: ids.get(t.id)! }))] }),
    ...(!others && job.videoTimelines && { videoTimelines: { ...job.videoTimelines, list: job.videoTimelines.list.filter((t) => t.id !== clip.nest!.id) } }),
  };
};

/** The clips and texts with every nested one as what is inside it, and those inside them: for programs that cannot play its file. `changed`: nested clips with something of their own that this leaves out. */
export const flattenNests = (job: Pick<BatchJob, 'videoInserts' | 'videoTexts' | 'videoTimelines' | 'syncEdits' | 'syncAudioTracks'>, depth = 4): { inserts: VideoInsert[]; texts: TextItem[]; edits: SyncEdits; tracks: NonNullable<BatchJob['syncAudioTracks']>; changed: string[] } => {
  const inserts: VideoInsert[] = [];
  const texts = [...(job.videoTexts ?? [])];
  const edits: SyncEdits = { ...job.syncEdits };
  const tracks = [...(job.syncAudioTracks ?? [])];
  const changed: string[] = [];
  const add = (clip: VideoInsert, left: number, off: boolean, gainDb = 0, muted = false) => {
    const inside = clip.nest && left > 0 ? insideOf(job, clip) : null;
    if (!inside) return void inserts.push(off ? { ...clip, off: true } : clip);
    if (insertSpeed(clip) !== 1 || clip.look || clip.transform || clip.keys || clip.fadeIn || clip.fadeOut || clip.dissolve || clip.mask || clip.masks || clip.crop || (clip.opacity ?? 1) < 1) changed.push(clip.file.name);
    // Its one sound is what its clips' own were: they take its place, as loud as it was.
    const one = edits[videoInsertClipKey(clip.id)]?.parts[0];
    const db = gainDb + (one?.gainDb ?? 0);
    const quiet = muted || !one || Boolean(one.muted);
    delete edits[videoInsertClipKey(clip.id)];
    for (const t of inside.tracks) if (!tracks.some((x) => x.id === t.id)) tracks.push(t);
    inside.clips.forEach((c) => {
      const id = `${clip.id}:${c.id}`;
      const sound = inside.sounds[videoInsertClipKey(c.id)];
      const own = sound && soundIn(sound, c, videoInsertClipKey(id), sound.audio!.track, db, quiet);
      if (own) edits[videoInsertClipKey(id)] = own;
      add({ ...c, id }, left - 1, off || Boolean(clip.off), 0, false);
    });
    if (!off && !clip.off) texts.push(...inside.texts.map((t) => ({ ...t, id: `${clip.id}:${t.id}` })));
  };
  (job.videoInserts ?? []).forEach((c) => add(c, depth, false));
  return { inserts, texts, edits, tracks, changed };
};

/** The sounds of a timeline between two times, for mixing into one: what plays, from where, how loud. */
export const soundsOf = (fields: TimelineFields, files: Record<string, AudioFileInfo>, start: number, end: number) => {
  const gain = new Map((fields.tracks ?? []).map((t) => [t.id, t.gainDb]));
  return audioParts(fields.sounds, fields.tracks, files).flatMap(({ part, file, track }) => {
    const until = part.start + (part.to - part.from) / part.rate;
    if (until <= start || part.start >= end) return [];
    const vol = underTrackLine(part, (fields.tracks ?? []).find((t) => t.id === track)?.line).vol;
    return [{ ...(vol?.length && { vol }), file, at: part.start - start, from: part.from, seconds: (part.to - part.from) / part.rate, rate: part.rate, gain: 10 ** (((part.gainDb ?? 0) + (gain.get(track) ?? 0)) / 20), fadeIn: part.fadeIn ?? 0, fadeOut: part.fadeOut ?? 0 }];
  });
};

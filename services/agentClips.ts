/*
 * Video edit's clips, V1's Blade cuts, its tracks and the lead-in, for AI
 * apps (MCP tools dhvani_app_clips, dhvani_app_v1_cut, dhvani_app_video_tracks,
 * dhvani_app_lead_in). Every change uses the same helpers as Video edit's own
 * buttons and drags, so it gives the same project; the caller sends clip
 * changes through updateVideoInserts so each clip's own sound follows.
 */

import { normalizeMask } from './clipMask.ts';
import {
  clampTrim,
  clipAfter,
  freezeAt,
  freeVideoTrack,
  insertFrom,
  insertSpeed,
  insertTrack,
  isBlendMode,
  isTrimmed,
  joinVideoInserts,
  placeVideoInsert,
  rippleDeleteVideoInsert,
  setInsertSpeed,
  splitV1,
  splitVideoInsert,
  toggleV1Piece,
  joinV1,
  trimVideoInsert,
  v1Pieces,
  videoInsertEnd,
  type MediaItem,
  type VideoInsert,
  type VideoTracks,
  type VideoTrim,
} from './videoEdit.ts';
import type { VideoInsertChange } from './videoInsertAudio.ts';

const ms = (t: number) => Math.round(t * 1000) / 1000;

/** What an AI app reads of the clips, the Media bin, V1's pieces and the tracks (no File objects). */
export const clipsState = (
  job: { videoInserts?: VideoInsert[] | null; videoMedia?: MediaItem[] | null; videoTrim?: VideoTrim | null; videoTracks?: VideoTracks | null; leadIn?: number | null },
  limit: number
) => ({
  limit,
  leadIn: job.leadIn ?? 0,
  clips: (job.videoInserts ?? []).map((c) => ({
    id: c.id,
    fileName: c.file?.name,
    track: insertTrack(c),
    start: c.start,
    end: ms(videoInsertEnd(c, limit)),
    from: insertFrom(c),
    speed: insertSpeed(c),
    ...(c.still ? { still: c.still } : {}),
    ...(c.freeze ? { freeze: true } : {}),
    ...(c.color ? { color: c.color } : {}),
    ...(c.fadeIn ? { fadeIn: c.fadeIn } : {}),
    ...(c.fadeOut ? { fadeOut: c.fadeOut } : {}),
    ...(c.opacity !== undefined ? { opacity: c.opacity } : {}),
    ...(c.blend ? { blend: c.blend } : {}),
    ...(c.detached ? { detached: true } : {}),
    ...(c.stabilise ? { stabilise: true } : {}),
    ...(c.mask ? { mask: c.mask } : {}),
    ...(c.compound ? { compound: c.compound.name } : {}),
  })),
  media: (job.videoMedia ?? []).map((m) => ({ id: m.id, fileName: m.file?.name, kind: m.kind, duration: m.duration, width: m.width, height: m.height })),
  v1: { trim: clampTrim(job.videoTrim, limit), pieces: v1Pieces(clampTrim(job.videoTrim, limit)) },
  tracks: job.videoTracks ?? {},
});

/** A clip changed in one of the ways Video edit's buttons do. */
export type ClipOp =
  | { op: 'move'; clipId: string; start?: number; track?: number }
  | { op: 'trim'; clipId: string; edge: 'start' | 'end'; at: number }
  | { op: 'split'; clipId: string; at: number }
  | { op: 'join'; clipId: string }
  | { op: 'speed'; clipId: string; speed: number }
  | { op: 'freeze'; clipId: string; at: number }
  | { op: 'delete'; clipId: string; ripple?: boolean }
  | {
      op: 'set';
      clipId: string;
      fadeIn?: number;
      fadeOut?: number;
      blend?: string;
      stabilise?: boolean;
      mask?: unknown;
      detached?: boolean;
      blur?: number;
      box?: { w: number; h: number };
    };

const within = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * The clips after `change`. `newId` makes the ids of a split's or freeze's new
 * pieces. Clips on a locked track are refused, as in Video edit.
 */
export const changeClip = (
  clips: VideoInsert[],
  change: ClipOp,
  limit: number,
  tracks: VideoTracks | null | undefined,
  newId: () => string
): { clips: VideoInsert[]; change: VideoInsertChange; note?: string } => {
  const clip = clips.find((c) => c.id === change.clipId);
  if (!clip) throw new Error(`No clip ${change.clipId}; dhvani_app_clips with action "read" lists them.`);
  const locked = new Set(tracks?.locked ?? []);
  if (locked.has(insertTrack(clip))) throw new Error(`V${insertTrack(clip)} is locked; unlock it with dhvani_app_video_tracks first.`);
  const others = clips.filter((c) => c.id !== clip.id);
  const swap = (next: VideoInsert) => clips.map((c) => (c.id === clip.id ? next : c));
  switch (change.op) {
    case 'move': {
      const track = change.track ?? insertTrack(clip);
      if (locked.has(track)) throw new Error(`V${track} is locked.`);
      const placed = placeVideoInsert(clip, change.start ?? clip.start, others, limit, track);
      if (!placed) throw new Error(`There is no room for it at ${change.start ?? clip.start} s on V${track}: another clip is there.`);
      return { clips: swap(placed), change: { linked: true } };
    }
    case 'trim':
      return { clips: swap(trimVideoInsert(clip, change.edge, change.at, others, limit)), change: { linked: true } };
    case 'split': {
      const id = newId();
      const halves = splitVideoInsert(clip, change.at, limit, id);
      if (!halves) throw new Error(`${change.at} s is not inside the clip (${clip.start}–${ms(videoInsertEnd(clip, limit))} s).`);
      return { clips: clips.flatMap((c) => (c.id === clip.id ? halves : [c])), change: { linked: true, splitFrom: { [id]: clip.id } }, note: `The new piece is ${id}.` };
    }
    case 'join': {
      const right = clipAfter(clip, clips, limit);
      const joined = right ? joinVideoInserts(clip, right, limit) : null;
      if (!right || !joined) throw new Error('Only two touching pieces of the same file, at the same speed, join.');
      return { clips: clips.filter((c) => c.id !== right.id).map((c) => (c.id === clip.id ? joined : c)), change: { linked: true } };
    }
    case 'speed':
      return { clips: swap(setInsertSpeed(clip, change.speed, others, limit)), change: { linked: true } };
    case 'freeze': {
      const ids: [string, string] = [newId(), newId()];
      const next = freezeAt(clip, change.at, clips, limit, ids);
      if (!next) throw new Error('A freeze frame goes at a time inside a clip that is not a still already.');
      return { clips: next, change: { linked: true, splitFrom: { [ids[1]]: clip.id } }, note: `The freeze frame is ${ids[0]}.` };
    }
    case 'delete':
      return { clips: change.ripple ? rippleDeleteVideoInsert(clip, clips, limit) : others, change: { linked: true } };
    case 'set': {
      const next: VideoInsert = { ...clip };
      const len = videoInsertEnd(clip, limit) - clip.start;
      if (change.fadeIn !== undefined) next.fadeIn = change.fadeIn > 0 ? ms(within(change.fadeIn, 0, len)) : undefined;
      if (change.fadeOut !== undefined) next.fadeOut = change.fadeOut > 0 ? ms(within(change.fadeOut, 0, len)) : undefined;
      if (change.blend !== undefined) {
        if (!isBlendMode(change.blend)) throw new Error('blend is normal, screen, multiply, overlay or add.');
        next.blend = change.blend === 'normal' ? undefined : change.blend;
      }
      if (change.stabilise !== undefined) next.stabilise = change.stabilise || undefined;
      if (change.mask !== undefined) next.mask = change.mask === null ? undefined : normalizeMask(change.mask) ?? undefined;
      if (change.detached !== undefined) next.detached = change.detached || undefined;
      if (change.blur !== undefined) next.blur = within(change.blur, 0, 1);
      if (change.box) next.box = { w: within(change.box.w, 0.02, 1), h: within(change.box.h, 0.02, 1) };
      return { clips: swap(next), change: { linked: true } };
    }
  }
};

/** A new clip put at `start` on `track` (or the first track with room above it), as a drop on the timeline does. */
export const placeNewClip = (clips: VideoInsert[], fresh: VideoInsert, limit: number, tracks: VideoTracks | null | undefined): VideoInsert => {
  const locked = new Set(tracks?.locked ?? []);
  const wanted = insertTrack(fresh);
  let track = freeVideoTrack(fresh, clips, limit, wanted);
  while (locked.has(track)) track = freeVideoTrack({ ...fresh, track: track + 1 }, clips, limit, track + 1);
  const placed = placeVideoInsert(fresh, fresh.start, clips, limit, track);
  if (!placed) throw new Error(`There is no room for the clip at ${fresh.start} s.`);
  return placed;
};

/** V1's Blade: cut at a time, leave a piece out or put it back, or take a cut away. */
export const cutV1 = (trim: VideoTrim | null | undefined, action: string, at: number, length: number): VideoTrim | null => {
  const now = clampTrim(trim, length);
  let next: VideoTrim | null = null;
  if (action === 'split') next = splitV1(now, at, length);
  else if (action === 'join') next = joinV1(now, at, length);
  else if (action === 'remove' || action === 'restore') {
    const piece = v1Pieces(now).find((p) => at >= p.start && at < p.end);
    if (!piece) throw new Error(`No piece of V1 at ${at} s.`);
    if (piece.removed === (action === 'remove')) throw new Error(`That piece is already ${action === 'remove' ? 'left out' : 'in'}.`);
    next = toggleV1Piece(now, piece, length);
    if (!next) throw new Error('At least 1 s of the video must stay.');
  } else throw new Error('action is split, join, remove or restore.');
  if (!next) throw new Error(action === 'split' ? `V1 can't be cut at ${at} s (at an end, or on a cut already).` : `There is no cut at ${at} s with both sides alike.`);
  return isTrimmed(next, length) ? next : null;
};

/** Video edit's track settings changed: shown count, hidden and locked tracks, V1 off, names. */
export const changeTracks = (
  tracks: VideoTracks | null | undefined,
  change: { hide?: number[]; show?: number[]; lock?: number[]; unlock?: number[]; v1Off?: boolean; names?: Record<string, string>; count?: number }
): VideoTracks | null => {
  const next: VideoTracks = { ...(tracks ?? {}) };
  const edit = (list: number[] | undefined, add: number[] = [], drop: number[] = []) => {
    const set = new Set(list ?? []);
    for (const t of add) if (Number.isInteger(t) && t >= 2) set.add(t);
    for (const t of drop) set.delete(t);
    return set.size ? [...set].sort((a, b) => a - b) : undefined;
  };
  next.hidden = edit(next.hidden, change.hide, change.show);
  next.locked = edit(next.locked, change.lock, change.unlock);
  if (change.v1Off !== undefined) next.v1Off = change.v1Off || undefined;
  if (change.count !== undefined) next.count = Math.max(1, Math.min(64, Math.round(change.count)));
  if (change.names) {
    const names = { ...(next.names ?? {}) };
    for (const [k, v] of Object.entries(change.names)) {
      const n = Number(k);
      if (!Number.isInteger(n) || n < 1) continue;
      const name = String(v ?? '').trim().slice(0, 40);
      if (!name || name === `Video ${n}`) delete names[n];
      else names[n] = name;
    }
    next.names = Object.keys(names).length ? names : undefined;
  }
  const clean = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)) as VideoTracks;
  return Object.keys(clean).length ? clean : null;
};

/**
 * The lead-in (black and silence before everything) or a cut off the video's
 * start: one or the other, as the whole-timeline drag gives. Returns the job
 * fields to save.
 */
export const leadPatch = (trim: VideoTrim | null | undefined, length: number, given: { leadIn?: number; cutStart?: number }) => {
  if (given.leadIn !== undefined && given.cutStart !== undefined && given.leadIn > 0 && given.cutStart > 0)
    throw new Error('Give a lead-in or a cut at the start, not both: the video either starts later or starts further in.');
  const lead = Math.max(0, Math.round((given.leadIn ?? 0) * 1000) / 1000);
  if (given.cutStart === undefined) return { leadIn: lead > 0.0005 ? lead : null };
  const kept = clampTrim({ ...clampTrim(trim, length), start: Math.max(0, given.cutStart) }, length);
  return { leadIn: lead > 0.0005 ? lead : null, videoTrim: isTrimmed(kept, length) ? kept : null };
};

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Clapperboard, Film, Image as ImageIcon, LoaderCircle, RotateCw, ScanEye, Trash2, X } from 'lucide-react';
import { TRIM_END_CURSOR, TRIM_START_CURSOR } from './trimCursors';
import { StableLabel } from './StableLabel';
import { generateTimelineClip, getGenerationModels, getMediaGenerationSettings, modelsFor, type ClipProgress, type GenerationProfile } from '../services/mediaGeneration';
import { Select, type SelectOption } from './Select';
import { boxAtPlayhead, boxInGap, cleanGenerations, dragBox, insertTrack, MIN_BOX_SECONDS, openStretchAt, videoInsertEnd, BOX_SECONDS, type HeldSpan, type SavedTakes, type VideoGenerations, type VideoInsert } from '../services/videoEdit';
import { explainGenerationError } from '../services/generationErrors';
import { ProblemNote, RegenForm, RegenPage, type ShotStatus } from './RegenerateClip';
import { cleanRegens, MAX_REGEN_SECONDS, regenText, shotPrompt, wordsToWrite, type RegenGroup, type RegenShot } from '../services/regenerate';
import { readStretch, type StretchSource } from '../services/regenerateRead';
import type { TextItem } from '../services/textOverlay';
import type { LaneClock } from './SyncEditTimeline';
import { formatTimecode } from './TimelineControls';
import {
  aspectOf, EMPTY_BOARD, fullPrompt, MAX_REF_BYTES, MAX_REFS, placeSpots, PLACEMENT_LABEL, ROLE_HINT, ROLE_LABEL, titleItem, WANT_ALL, withMotion,
  type Density, type DirectorWant, type Placement, type ReferenceBoard, type ReferenceScreen, type TitleSpot, type VisualSpot,
} from '../services/visualDirector';
import type { DynamicZoom } from '../services/videoEdit';
import { describeRefs, planVisuals, stillFromPicture } from '../services/visualDirectorApi';

/*
 * Generate boxes (Mock A): a picture or video made right on the video tracks.
 * A double-click in a gap (or Shift + G at the playhead) holds the spot with a
 * dashed box; a small form on the box takes the prompt; the box then shows the
 * work while the editing goes on, and the clip lands in it when it is ready.
 * A clip made this way keeps its takes: generate again and flip between them.
 */

export interface GenerateBox extends HeldSpan {
  id: string;
  kind: GenerationProfile;
  prompt: string;
  /** Video: start from the timeline's frame at the box's start. */
  useFrame: boolean;
  /** Video: a picture of the user's own to start from (instead of the frame). */
  reference: File | null;
  /** suggested: the Visual Director put it there; it waits for Accept or Skip. */
  state: 'suggested' | 'draft' | 'running' | 'failed';
  progress: ClipProgress | null;
  /** The gateway's own words when it failed (shown explained, with these under Details). */
  error: string;
  /** The model it was sent to. */
  model?: string;
  /** A model picked beside the prompt for this box; the one in API settings when unset. */
  pick?: string;
  /** Generate again on a clip: the clip whose next take this is. The box sits over it. */
  retake?: string;
  /** Visual Director: why this spot (shown on the box). */
  reason?: string;
  /** A picture's slow move once it lands (Visual Director's Motion). */
  motion?: DynamicZoom;
  /** Where the clip sits in the picture; full when unset. */
  placement?: Placement;
  /** A reference board picture this spot uses (its role says how). */
  refId?: string;
  /** Accepted from the Visual Director: made with "Generate accepted". */
  accepted?: boolean;
  /** Set when it lands: the clip is the user's own picture as it is (a slow push in). */
  asIs?: boolean;
  /** Regenerate in the dub language: the group and shot it makes (-1: the box holding a group not made yet). */
  regen?: { group: string; shot: number };
  /** Made as soon as it is on the timeline (a regenerated shot). */
  go?: boolean;
}

/** What is said on the timeline, for the Visual Director. */
export interface DirectorSource {
  lines: () => { start: number; end: number; text: string }[];
  language?: string;
  /** The board is kept per project while the app is open. */
  projectKey: string;
  /** The texts on the timeline now, so a title goes on a row none of them holds. */
  texts?: () => TextItem[];
  /** Puts accepted titles on the timeline as texts (one change: one Undo takes them back). */
  addTexts?: (items: TextItem[]) => void;
}

/** A title Suggest visuals offers, waiting for Accept or Skip. */
export type TitleSuggestion = TitleSpot & { id: string };

const boards = new Map<string, ReferenceBoard>();

/** A generated clip's takes, by its clip id; kept with the project. */
type Takes = SavedTakes;

/** Why a box that was being made is kept as failed when the project saves or Video edit closes. */
const STOPPED = 'Stopped when Video edit closed: nothing was placed.';

/** What the project keeps: boxes (none running) and every take. */
const toSaved = (boxes: GenerateBox[], takes: Record<string, Takes>, regens: RegenGroup[]): VideoGenerations | null => {
  if (boxes.length === 0 && Object.keys(takes).length === 0 && regens.length === 0) return null;
  return {
    boxes: boxes.map(({ id, track, start, end, kind, prompt, useFrame, reference, model, error, retake, state, reason, placement, motion, refId, accepted, regen }) => ({
      id, track, start, end, kind, prompt, useFrame, reference,
      ...(model && { model }),
      error: state === 'running' ? STOPPED : error,
      ...(retake && { retake }),
      ...(state === 'suggested' && { suggested: true }),
      ...(reason && { reason }),
      ...(placement && { placement }),
      ...(motion && { motion }),
      ...(refId && { refId }),
      ...(accepted && { accepted }),
      ...(regen && { regen }),
    })),
    takes,
    ...(regens.length > 0 && { regens }),
  };
};
/** What the project keeps, in short, so a save happens only on a real change (not on each progress tick). */
const fingerprint = (boxes: GenerateBox[], takes: Record<string, Takes>, regens: RegenGroup[]) =>
  JSON.stringify([
    regens.map(({ shots, ...g }) => [g, shots.map(({ thumb, ...shot }) => [shot, thumb?.length ?? 0])]),
    boxes.map((b) => [b.id, b.track, b.start, b.end, b.kind, b.prompt, b.useFrame, b.reference?.name ?? '', b.reference?.size ?? 0, b.model ?? '',
      b.state === 'running' ? STOPPED : b.error, b.state === 'suggested', b.retake ?? '', b.reason ?? '', b.placement ?? '', b.motion ?? '', b.refId ?? '', Boolean(b.accepted), b.regen ?? null]),
    Object.entries(takes).map(([id, t]) => [id, t.prompt, t.kind, t.files.length, t.shown, t.models ?? []]),
  ]);

const SNAP_PX = 8;
const errorText = (error: unknown) => {
  if (!(error instanceof Error)) return 'The request failed.';
  const status = (error as { status?: number }).status;
  // The status goes in front when the words don't carry it, so the explanation can use it.
  return status && status >= 400 && !/\(\d{3}\)/.test(error.message) ? `(${status}) ${error.message}` : error.message;
};
const aborted = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';

/** One frame of a video file at `t` seconds, as a JPEG no wider or taller than `maxSide`. */
export const frameFromVideo = async (url: string, t: number, maxSide = 1280): Promise<File> => {
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  video.playsInline = true;
  video.src = url;
  const once = (event: string) =>
    new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('The video did not answer in time.')), 15000);
      video.addEventListener(event, () => { window.clearTimeout(timer); resolve(); }, { once: true });
      video.addEventListener('error', () => { window.clearTimeout(timer); reject(new Error('The video could not be read.')); }, { once: true });
    });
  try {
    if (video.readyState < 1) await once('loadedmetadata');
    video.currentTime = Math.max(0, Math.min(t, (video.duration || t) - 0.05));
    await once('seeked');
    const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(2, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(2, Math.round(video.videoHeight * scale));
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob) throw new Error('The frame could not be taken.');
    return new File([blob], `frame-${t.toFixed(2)}.jpg`, { type: 'image/jpeg' });
  } finally {
    video.removeAttribute('src');
    video.load();
  }
};

/** The picture size a generated still is made in: the timeline's shape, at most 1920 on its long side. */
const stillSize = (size: { width: number; height: number } | null) => {
  if (!size || !(size.width > 0 && size.height > 0)) return undefined;
  const scale = Math.min(1, 1920 / Math.max(size.width, size.height));
  const even = (n: number) => Math.max(16, Math.round((n * scale) / 2) * 2);
  return { width: even(size.width), height: even(size.height) };
};

export const useGenerateBoxes = ({
  clips,
  limit,
  top,
  locked,
  pictureSize,
  frameAt,
  now,
  snapOn,
  land,
  retake,
  flip,
  onMessage,
  director,
  saved,
  onSave,
  regenerate = null,
}: {
  clips: VideoInsert[];
  limit: number;
  top: number;
  locked: ReadonlySet<number>;
  /** The timeline's picture (after the Frame), for a still's shape. */
  pictureSize: { width: number; height: number } | null;
  /** V1's frame at a timeline time, to start a video from; null when there is no video to take it from. */
  frameAt: ((t: number) => Promise<File>) | null;
  now: () => number;
  snapOn: boolean;
  /** Puts a finished file where the box is (or on a free track over it); its new clip id. */
  land: (file: File, box: GenerateBox, hasAudio: boolean, signal: AbortSignal) => Promise<string>;
  /** Plays a new take in a clip's place; the clip's new id. */
  retake: (clipId: string, file: File, silent?: boolean) => Promise<string | null>;
  /** Shows another take in a clip's place, without a message; the clip's new id. */
  flip: (clipId: string, file: File, silent?: boolean) => Promise<string | null>;
  onMessage: (text: string) => void;
  director?: DirectorSource | null;
  /** What the project kept (job.videoGenerations), read once when Video edit opens. */
  saved?: unknown;
  /** Keeps the boxes and takes with the project; null when there are none. */
  onSave?: (generations: VideoGenerations | null) => void;
  /** Regenerate in the dub language; null when there is no dub language. */
  regenerate?: RegenerateHost | null;
}) => {
  const [first] = useState(() => {
    const ids = new Set(clips.map((clip) => clip.id));
    const kept = cleanGenerations(saved, ids);
    const regens = cleanRegens(kept.regens, ids);
    // A box of a group that is gone goes with it.
    return { ...kept, regens, boxes: kept.boxes.filter((box) => !box.regen || regens.some((g) => g.id === box.regen?.group)) };
  });
  const [regens, setRegens] = useState<RegenGroup[]>(first.regens);
  const [regenSteps, setRegenSteps] = useState<Record<string, string>>({});
  const [regenPage, setRegenPage] = useState<string | null>(null);
  const [videoGateway, setVideoGateway] = useState<GatewayInfo | null>(null);
  const readTasks = useRef(new Map<string, AbortController>());
  const [boxes, setBoxes] = useState<GenerateBox[]>(() =>
    first.boxes.map(({ suggested, placement, ...box }) => ({
      ...box,
      ...(placement && { placement: placement as Placement }),
      state: suggested ? 'suggested' : box.error ? 'failed' : 'draft',
      progress: null,
    }))
  );
  const boardKey = director?.projectKey ?? '';
  const [board, setBoardState] = useState<ReferenceBoard>(() => boards.get(boardKey) ?? EMPTY_BOARD);
  const setBoard = (next: ReferenceBoard | ((was: ReferenceBoard) => ReferenceBoard)) =>
    setBoardState((was) => {
      const value = typeof next === 'function' ? next(was) : next;
      boards.set(boardKey, value);
      return value;
    });
  const [planning, setPlanning] = useState(false);
  /** What Suggest visuals adds, and how much (the Suggestions panel's chips). */
  const [want, setWant] = useState<DirectorWant>(WANT_ALL);
  const [density, setDensity] = useState<Density>('medium');
  /** Titles offered and not yet taken or skipped (not kept with the project: Suggest again brings them back). */
  const [titleSpots, setTitleSpots] = useState<TitleSuggestion[]>([]);
  const [reading, setReading] = useState(false);
  const [boardOpen, setBoardOpen] = useState(false);
  const planTask = useRef<AbortController | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [takes, setTakes] = useState<Record<string, Takes>>(first.takes);
  // Kept with the project on every real change; a box being made is kept as stopped, so reopening offers Try again.
  const savedPrint = useRef(fingerprint(boxes, takes, regens));
  const save = useRef(onSave);
  save.current = onSave;
  useEffect(() => {
    const print = fingerprint(boxes, takes, regens);
    if (print === savedPrint.current) return;
    savedPrint.current = print;
    save.current?.(toSaved(boxes, takes, regens));
  }, [boxes, takes, regens]);
  const work = useRef(new Map<string, AbortController>());
  const latest = useRef({ boxes, land, retake, flip, takes, board, regens, regenerate, clips });
  latest.current = { boxes, land, retake, flip, takes, board, regens, regenerate, clips };
  useEffect(() => () => {
    work.current.forEach((task) => task.abort());
    readTasks.current.forEach((task) => task.abort());
    planTask.current?.abort();
  }, []);

  /** Boxes that hold room on a track: a retake box sits over its clip and holds nothing. */
  const held = (except?: string): HeldSpan[] => boxes.filter((box) => !box.retake && box.id !== except);
  const update = (id: string, patch: Partial<GenerateBox>) => setBoxes((list) => list.map((box) => (box.id === id ? { ...box, ...patch } : box)));
  const drop = (id: string) => {
    work.current.get(id)?.abort();
    work.current.delete(id);
    // The box holding a group not made yet takes the group with it.
    const holder = boxes.find((box) => box.id === id && box.regen?.shot === -1)?.regen?.group;
    if (holder && regens.find((g) => g.id === holder)?.state !== 'made') {
      readTasks.current.get(holder)?.abort();
      setRegens((list) => list.filter((g) => g.id !== holder));
      setRegenPage((was) => (was === holder ? null : was));
    }
    setBoxes((list) => list.filter((box) => box.id !== id));
    setOpen((was) => (was === id ? null : was));
  };
  const add = (span: HeldSpan, extra?: Partial<GenerateBox>) => {
    const box: GenerateBox = { id: crypto.randomUUID(), ...span, kind: 'image', prompt: '', useFrame: false, reference: null, state: 'draft', progress: null, error: '', ...extra };
    setBoxes((list) => [...list, box]);
    setOpen(box.id);
    onMessage('');
    return box.id;
  };

  /** A double-click on a video track. */
  const addInGap = (track: number, at: number) => {
    if (locked.has(track)) {
      onMessage(`V${track} is locked: unlock it to generate on it.`);
      return;
    }
    const span = boxInGap(clips, held(), at, limit, track);
    if (span) add(span);
  };

  /** Shift + G, the toolbar button, a track's menu: a box at the playhead, on `track` or the lowest one with room. */
  const addAtPlayhead = (track?: number) => {
    const at = now();
    if (at < 0) return onMessage('Move the playhead past the lead-in to generate there.');
    if (at >= limit) return onMessage('Move the playhead before the end of the video to generate there.');
    if (track !== undefined && locked.has(track)) return onMessage(`V${track} is locked: unlock it to generate on it.`);
    let span: HeldSpan | null;
    if (track === undefined) span = boxAtPlayhead(clips, held(), at, limit, top, locked);
    else {
      const room = openStretchAt(clips, held(), at, limit, track);
      span = room && room.end - at >= MIN_BOX_SECONDS ? { track, start: at, end: Math.min(room.end, at + BOX_SECONDS) } : null;
    }
    if (!span) return onMessage(track === undefined ? 'No room at the playhead on any video track.' : `V${track} has a clip or a box at the playhead: move the playhead to a gap.`);
    add(span);
  };

  /** ↻ on a generated clip: a box over it with the same prompt; what it makes is the clip's next take. */
  const generateAgain = (clip: VideoInsert) => {
    const info = takes[clip.id];
    const existing = boxes.find((box) => box.retake === clip.id);
    if (existing) return setOpen(existing.id);
    add(
      { track: insertTrack(clip), start: clip.start, end: videoInsertEnd(clip, limit) },
      { retake: clip.id, kind: info?.kind ?? 'image', prompt: info?.prompt ?? '', useFrame: info?.useFrame ?? false, reference: info?.reference ?? null, ...regenMarkOf(clip.id) }
    );
  };

  /* ---- Regenerate in the dub language (Mock A: on the clip; Mock B: shot by shot) ---- */

  const updateGroup = (id: string, patch: Partial<RegenGroup>) => setRegens((list) => list.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  const updateShot = (id: string, n: number, patch: Partial<RegenShot>) =>
    setRegens((list) => list.map((g) => (g.id === id ? { ...g, shots: g.shots.map((shot, i) => (i === n ? { ...shot, ...patch } : shot)) } : g)));
  /** The regenerated shot a clip is, so a new take of it still belongs to its shot. */
  const regenMarkOf = (clipId: string): Partial<GenerateBox> => {
    for (const g of latest.current.regens) {
      const shot = g.shots.findIndex((s) => s.clipId === clipId);
      if (shot >= 0) return { regen: { group: g.id, shot } };
    }
    return {};
  };
  /** A clip took another id (a new take, another take shown): its shot follows. */
  const renameRegenClip = (from: string, to: string) =>
    setRegens((list) => list.map((g) => (g.shots.some((s) => s.clipId === from) ? { ...g, shots: g.shots.map((s) => (s.clipId === from ? { ...s, clipId: to } : s)) } : g)));
  const setStep = (id: string, text: string) =>
    setRegenSteps(({ [id]: _, ...rest }) => (text ? { ...rest, [id]: text } : rest));
  /** The lowest unlocked track from `from` up with `start`–`end` free of clips and boxes. */
  const freeTrackFrom = (from: number, start: number, end: number) => {
    const taken = [
      ...clips.map((clip) => ({ track: insertTrack(clip), start: clip.start, end: videoInsertEnd(clip, limit) })),
      ...held(),
    ];
    for (let track = Math.max(2, from); ; track++) {
      if (locked.has(track)) continue;
      if (!taken.some((span) => span.track === track && span.start < end - 1e-3 && span.end > start + 1e-3) || track > 64) return track;
    }
  };

  /** Right-click → Regenerate in <language>: a box over the clip (or, for V1, at the playhead) and its form. */
  const startRegen = (from: 'v1' | VideoInsert) => {
    const host = regenerate;
    if (!host) return;
    const source = from === 'v1' ? 'v1' : from.id;
    const waiting = source !== 'v1' && regens.find((g) => g.source === source && g.state !== 'made');
    const waitingBox = waiting && boxes.find((box) => box.regen?.group === waiting.id && box.regen.shot === -1);
    if (waitingBox) return setOpen(waitingBox.id);
    let start: number;
    let end: number;
    let track: number;
    if (from === 'v1') {
      start = Math.max(0, Math.min(now(), limit - 0.5));
      end = Math.min(limit, start + 8);
      track = freeTrackFrom(2, start, start + 0.5);
      const open = openStretchAt(clips, held(), start, limit, track);
      if (open) end = Math.min(end, open.end);
    } else {
      start = from.start;
      end = videoInsertEnd(from, limit);
      track = freeTrackFrom(insertTrack(from) + 1, start, end);
    }
    end = Math.min(end, start + MAX_REGEN_SECONDS);
    if (end - start < 0.5) return onMessage('Too short to regenerate: pick a stretch of at least half a second.');
    const group: RegenGroup = {
      id: crypto.randomUUID(),
      source,
      name: from === 'v1' ? 'V1' : from.file.name,
      track,
      start,
      end,
      language: host.language,
      note: '',
      how: 'frame',
      textBy: 'dhvani',
      state: 'draft',
      shots: [],
    };
    setRegens((list) => [...list, group]);
    add({ track, start, end }, { kind: 'video', regen: { group: group.id, shot: -1 } });
    if (from === 'v1') onMessage('Drag the box over the part of the video to make again, then Read the clip.');
    // A clip is read at once: its words show in the form.
    else void readGroup(group, { start, end });
  };

  /** Reads the group's stretch: its shots, what each shows, its words in the language. */
  const readGroup = async (group: RegenGroup, span?: { start: number; end: number }) => {
    const host = latest.current.regenerate;
    if (!host) return;
    const holder = latest.current.boxes.find((box) => box.regen?.group === group.id && box.regen.shot === -1);
    let { start, end } = span ?? holder ?? group;
    if (group.source !== 'v1') {
      const clip = latest.current.clips.find((c) => c.id === group.source);
      if (clip) {
        start = Math.max(start, clip.start);
        end = Math.min(end, videoInsertEnd(clip, limit));
      }
    }
    const source = host.source(group.source);
    if (!source || !(end - start >= 0.5)) {
      updateGroup(group.id, { error: source ? 'The box is too short: drag it over at least half a second.' : 'The video to read is gone from the timeline.' });
      return;
    }
    readTasks.current.get(group.id)?.abort();
    const task = new AbortController();
    readTasks.current.set(group.id, task);
    setStep(group.id, 'Opening the video');
    updateGroup(group.id, { error: undefined });
    try {
      const shots = await readStretch(source, { start, end, language: group.language, note: group.note }, task.signal, (text) => setStep(group.id, text));
      updateGroup(group.id, { shots, start, end, state: 'read', error: undefined });
    } catch (error) {
      if (task.signal.aborted || aborted(error)) return;
      updateGroup(group.id, { error: errorText(error) });
      onMessage(`Reading the clip didn't work: ${errorText(error)}`);
    } finally {
      if (readTasks.current.get(group.id) === task) {
        readTasks.current.delete(group.id);
        setStep(group.id, '');
      }
    }
  };

  /** A box that makes shot `n` of a group, made as soon as it is on the timeline. */
  const shotBox = (group: RegenGroup, n: number): GenerateBox => {
    const shot = group.shots[n];
    const clip = shot.clipId ? latest.current.clips.find((c) => c.id === shot.clipId) : undefined;
    return {
      id: crypto.randomUUID(),
      ...(clip ? { track: insertTrack(clip), start: clip.start, end: videoInsertEnd(clip, limit), retake: clip.id } : { track: group.track, start: shot.start, end: shot.end }),
      kind: 'video',
      prompt: shotPrompt(shot, group),
      useFrame: group.how === 'frame',
      reference: null,
      state: 'draft',
      progress: null,
      error: '',
      regen: { group: group.id, shot: n },
      go: true,
    };
  };
  /** Regenerate: every shot not kept and not made yet goes to the video model. */
  const makeGroup = (id: string) => {
    const group = latest.current.regens.find((g) => g.id === id);
    if (!group || group.shots.length === 0) return;
    const busy = new Set(latest.current.boxes.filter((box) => box.regen?.group === id && box.state === 'running').map((box) => box.regen?.shot));
    const made = group.shots.flatMap((shot, n) => (shot.keep || shot.clipId || busy.has(n) ? [] : [shotBox(group, n)]));
    setBoxes((list) => [...list.filter((box) => !(box.regen?.group === id && (box.regen.shot === -1 || (box.state !== 'running' && made.some((m) => m.regen?.shot === box.regen?.shot))))), ...made]);
    updateGroup(id, { state: 'made' });
    setOpen(null);
    onMessage(made.length ? `Making ${made.length} shot${made.length === 1 ? '' : 's'} in ${group.language} on V${group.track}. Keep editing; each lands when it is ready.` : '');
  };
  /** One shot again: a new take over its clip, or made for the first time. */
  const redoShot = (id: string, n: number) => {
    const group = latest.current.regens.find((g) => g.id === id);
    if (!group?.shots[n]) return;
    const box = shotBox(group, n);
    setBoxes((list) => [...list.filter((b) => !(b.regen?.group === id && b.regen.shot === n && b.state !== 'running')), box]);
    updateShot(id, n, { keep: undefined });
  };
  /** Use the original: the shot's new clip and its words go; the old video shows again. */
  const useOriginal = (id: string, n: number) => {
    const group = latest.current.regens.find((g) => g.id === id);
    const shot = group?.shots[n];
    if (!shot) return;
    if (shot.clipId) regenerate?.removeClip(shot.clipId);
    if (shot.textIds?.length) regenerate?.onTexts([], shot.textIds);
    setBoxes((list) => list.filter((b) => !(b.regen?.group === id && b.regen.shot === n && b.state !== 'running')));
    updateShot(id, n, { clipId: undefined, textIds: undefined, keep: true });
  };
  /** A shot's clip landed: it is the shot's now, and Dhvani writes its words over it (once). */
  const regenLanded = (mark: { group: string; shot: number }, clipId: string) => {
    const group = latest.current.regens.find((g) => g.id === mark.group);
    const shot = group?.shots[mark.shot];
    const host = latest.current.regenerate;
    if (!group || !shot) return;
    let textIds = shot.textIds;
    const words = wordsToWrite(shot.texts).filter((t) => t.replace.trim() !== t.text.trim());
    if (group.textBy === 'dhvani' && !textIds?.length && words.length && host) {
      const items = words.map((t) => regenText(t, shot, crypto.randomUUID(), host.aspect));
      host.onTexts(items, []);
      textIds = items.map((item) => item.id);
    }
    updateShot(group.id, mark.shot, { clipId, keep: undefined, ...(textIds && { textIds }) });
  };
  const shotStatus = (group: RegenGroup, n: number): ShotStatus => {
    const box = boxes.find((b) => b.regen?.group === group.id && b.regen.shot === n);
    if (box?.state === 'running') {
      const p = box.progress;
      return { state: 'running', progress: p ? `${p.text}${p.percent != null ? ` ${Math.round(p.percent)}%` : ''}` : 'Making' };
    }
    if (box?.state === 'failed') return { state: 'failed', error: box.error };
    if (box?.go) return { state: 'running', progress: 'Starting' };
    const shot = group.shots[n];
    return { state: shot?.clipId ? 'done' : shot?.keep ? 'kept' : 'waiting' };
  };
  // Shots to make start as soon as they are on the timeline.
  useEffect(() => {
    for (const box of boxes) {
      if (!box.go || box.state !== 'draft') continue;
      update(box.id, { go: false });
      void run(box.id);
    }
  });
  // The video model's name for the form and the page.
  const regenShown = Boolean(regenPage) || boxes.some((box) => box.id === open && box.regen?.shot === -1);
  useEffect(() => {
    if (!regenShown) return;
    let live = true;
    void gatewayInfo('video').then((info) => live && setVideoGateway(info));
    return () => {
      live = false;
    };
  }, [regenShown]);

  /* ---- Visual Director ---- */

  /** Suggest visuals: spots from what is said, as suggested boxes; earlier suggestions nobody took are replaced. */
  const suggest = async (amount: Density = density, wanted: DirectorWant = want) => {
    if (!director) return onMessage('Open a project with a dub or captions to suggest visuals.');
    const lines = director.lines().filter((l) => l.text.trim() && l.end > l.start && l.start < limit);
    if (!lines.length) return onMessage('Nothing is said on the timeline yet: Visual Director reads the captions.');
    planTask.current?.abort();
    const task = new AbortController();
    planTask.current = task;
    setPlanning(true);
    onMessage('Visual Director is reading what is said…');
    try {
      const { board: now } = latest.current;
      const planned = await planVisuals(
        {
          lines: lines.map(({ start, end, text }) => ({ start, end, text })),
          language: director.language,
          density: amount,
          aspect: aspectOf(pictureSize),
          bible: now.bible,
          refs: now.refs.map(({ id, role, note }) => ({ id, role, note })),
          limit,
          want: wanted,
        },
        task.signal
      );
      if (task.signal.aborted) return;
      const titles = (wanted.titles ? planned.titles ?? [] : []).map((t) => ({ ...t, id: crypto.randomUUID() }));
      setTitleSpots(titles);
      const kept = latest.current.boxes.filter((box) => box.state !== 'suggested');
      // Each picture with its slow move (when Motion is on), none moving like the one before.
      const spots: VisualSpot[] = wanted.motion ? withMotion(planned.spots) : planned.spots.map(({ motion: _m, ...spot }) => spot);
      const placed = wanted.pictures ? placeSpots(spots, { clips, held: kept.filter((box) => !box.retake), limit, top, locked }) : [];
      const fresh: GenerateBox[] = placed.map((spot) => ({
        id: crypto.randomUUID(),
        track: spot.track,
        start: spot.start,
        end: spot.end,
        kind: spot.kind,
        prompt: spot.prompt,
        useFrame: false,
        reference: null,
        state: 'suggested',
        progress: null,
        error: '',
        reason: spot.reason,
        placement: spot.placement,
        ...(spot.motion && { motion: spot.motion }),
        ...(spot.ref && { refId: spot.ref }),
      }));
      setBoxes([...kept, ...fresh]);
      const lost = (wanted.pictures ? spots.length : 0) - placed.length;
      const parts = [fresh.length ? `${fresh.length} picture${fresh.length === 1 ? '' : 's'}` : '', titles.length ? `${titles.length} title${titles.length === 1 ? '' : 's'}` : ''].filter(Boolean);
      onMessage(
        parts.length
          ? `${parts.join(' and ')} suggested${lost ? ` (${lost} picture${lost === 1 ? '' : 's'} had no room)` : ''}: Accept or Skip each in Suggestions, or Make all.`
          : 'Visual Director found nothing that needs a picture or a title.'
      );
    } catch (error) {
      if (task.signal.aborted || aborted(error)) return;
      onMessage(errorText(error));
    } finally {
      if (planTask.current === task) {
        planTask.current = null;
        setPlanning(false);
      }
    }
  };

  const accept = (id: string) => {
    update(id, { state: 'draft', accepted: true });
    setOpen(null);
  };
  /** Skip: a suggestion goes. */
  const skip = (id: string) => drop(id);
  const acceptedBoxes = boxes.filter((box) => box.accepted && (box.state === 'draft' || box.state === 'failed'));
  const generateAccepted = () => acceptedBoxes.forEach((box) => void run(box.id));
  const clearSuggestions = () => {
    setBoxes((list) => list.filter((box) => box.state !== 'suggested'));
    setTitleSpots([]);
  };
  /** Titles cost nothing: Accept puts them on the timeline at once, all in one change. */
  const placeTitles = (ids: string[]) => {
    const add = director?.addTexts;
    const taking = titleSpots.filter((t) => ids.includes(t.id));
    if (!add || taking.length === 0) return 0;
    const items: TextItem[] = [];
    for (const t of taking) items.push(titleItem(t, [...(director?.texts?.() ?? []), ...items], limit));
    add(items);
    setTitleSpots((list) => list.filter((t) => !ids.includes(t.id)));
    return items.length;
  };
  const acceptTitle = (id: string) => {
    if (placeTitles([id])) onMessage('The title is on the timeline: change its words, look or animation in the Inspector.');
  };
  const skipTitle = (id: string) => setTitleSpots((list) => list.filter((t) => t.id !== id));
  /** Make all: every title on the timeline, every suggested and accepted picture made (each lands when ready). */
  const makeAll = () => {
    const titles = placeTitles(titleSpots.map((t) => t.id));
    const pictures = boxes.filter((box) => box.state === 'suggested' || (box.accepted && (box.state === 'draft' || box.state === 'failed'))).length;
    setBoxes((list) => list.map((box) => (box.state === 'suggested' || (box.accepted && (box.state === 'draft' || box.state === 'failed')) ? { ...box, state: 'draft', accepted: true, go: true } : box)));
    setOpen(null);
    const parts = [titles ? `${titles} title${titles === 1 ? '' : 's'} placed` : '', pictures ? `${pictures} picture${pictures === 1 ? '' : 's'} being made (each lands when ready; keep editing)` : ''].filter(Boolean);
    onMessage(parts.length ? `${parts.join(' · ')}.` : 'Nothing to make: Suggest first.');
  };

  /* ---- reference board ---- */

  const addRefs = (files: File[]) => {
    const pictures = files.filter((f) => /^image\/(png|jpeg|webp)$/.test(f.type));
    if (pictures.length < files.length) onMessage('Reference screens must be PNG, JPEG, or WebP pictures.');
    const big = pictures.filter((f) => f.size > MAX_REF_BYTES);
    if (big.length) onMessage(`${big[0].name} is over 4 MB: use a smaller picture.`);
    setBoard((was) => {
      const room = MAX_REFS - was.refs.length;
      const added: ReferenceScreen[] = pictures
        .filter((f) => f.size <= MAX_REF_BYTES)
        .slice(0, Math.max(0, room))
        .map((file) => ({ id: `ref${Math.random().toString(36).slice(2, 7)}`, file, url: URL.createObjectURL(file), role: 'style', note: '' }));
      return { ...was, refs: [...was.refs, ...added] };
    });
  };
  const setRefRole = (id: string, role: ReferenceScreen['role']) =>
    setBoard((was) => ({ ...was, refs: was.refs.map((r) => (r.id === id ? { ...r, role, note: r.role === role ? r.note : '' } : r)) }));
  const removeRef = (id: string) => {
    setBoard((was) => {
      const gone = was.refs.find((r) => r.id === id);
      if (gone) URL.revokeObjectURL(gone.url);
      return { ...was, refs: was.refs.filter((r) => r.id !== id) };
    });
    setBoxes((list) => list.map((box) => (box.refId === id ? { ...box, refId: undefined } : box)));
  };
  const setBible = (bible: string) => setBoard((was) => ({ ...was, bible }));
  /** Read the pictures: a note for each and the style bible. */
  const readRefs = async () => {
    const { refs } = latest.current.board;
    if (!refs.length || reading) return;
    setReading(true);
    try {
      const result = await describeRefs(refs, new AbortController().signal);
      setBoard((was) => ({
        refs: was.refs.map((r) => ({ ...r, note: result.refs.find((n) => n.id === r.id)?.note || r.note })),
        bible: result.bible || was.bible,
        palette: result.palette.length ? result.palette : was.palette,
      }));
      onMessage('Reference screens read: the style bible goes into every prompt.');
    } catch (error) {
      onMessage(errorText(error));
    } finally {
      setReading(false);
    }
  };

  const run = async (id: string) => {
    const box = latest.current.boxes.find((b) => b.id === id);
    const asIs = latest.current.board.refs.some((r) => r.id === box?.refId && r.role === 'asis');
    if (!box || box.state === 'running' || (!box.prompt.trim() && !asIs)) return;
    const task = new AbortController();
    work.current.set(id, task);
    update(id, { state: 'running', progress: { text: 'Starting', percent: null }, error: '' });
    setOpen((was) => (was === id ? null : was));
    let model = box.model;
    try {
      const { board: shownBoard } = latest.current;
      const ref = shownBoard.refs.find((r) => r.id === box.refId) ?? null;
      let file: File;
      if (ref?.role !== 'asis') {
        const info = await gatewayInfo(box.kind);
        if (info.gap && !box.pick) throw new Error(info.gap);
        model = box.pick || info.model;
        update(id, { model });
      }
      if (ref?.role === 'asis') {
        update(id, { progress: { text: 'Placing your picture', percent: null } });
        file = await stillFromPicture(ref.file, box.end - box.start, stillSize(pictureSize), task.signal);
      } else {
        let reference: File | null = null;
        if (box.kind === 'video') {
          const group = box.regen ? latest.current.regens.find((g) => g.id === box.regen?.group) : undefined;
          const source = group && box.useFrame ? latest.current.regenerate?.source(group.source) : null;
          if (box.reference) reference = box.reference;
          else if (source && group) {
            // A regenerated shot starts from its own first frame, in the old video.
            update(id, { progress: { text: 'Taking the frame', percent: null } });
            const shot = group.shots[box.regen?.shot ?? -1];
            const at = shot ? shot.start : box.start;
            reference = await frameFromVideo(source.url, source.fileTime(Math.min(at + 0.04, (shot?.end ?? box.end) - 0.01)));
          } else if (ref) reference = ref.file;
          else if (box.useFrame && frameAt) {
            update(id, { progress: { text: 'Taking the frame', percent: null } });
            reference = await frameAt(box.start);
          }
        }
        file = await generateTimelineClip(
          { kind: box.kind, prompt: fullPrompt(box.prompt, shownBoard, ref), seconds: box.end - box.start, size: stillSize(pictureSize), reference, model: box.pick || undefined },
          task.signal,
          (progress) => update(id, { progress })
        );
      }
      update(id, { progress: { text: 'Placing', percent: 100 } });
      const now = latest.current;
      const keep = { prompt: box.prompt.trim(), kind: box.kind, useFrame: box.useFrame, reference: box.reference };
      if (box.retake) {
        const before = now.takes[box.retake];
        const placed = await now.retake(box.retake, file, Boolean(box.regen));
        if (!placed) throw new Error('The clip is gone or busy: the new take could not go in its place.');
        const files = [...(before?.files ?? []), file];
        const models = [...(before?.models ?? before?.files.map(() => '') ?? []), model ?? ''];
        setTakes(({ [box.retake]: _, ...rest }) => ({ ...rest, [placed]: { ...keep, files, models, shown: files.length - 1 } }));
        renameRegenClip(box.retake, placed);
        if (box.regen) regenLanded(box.regen, placed);
        onMessage(`Take ${files.length} of ${files.length} is in the clip's place. Click the take number to go back to another.`);
      } else {
        const asIs = ref?.role === 'asis';
        // A regenerated shot is silent: the old video's own sound plays on under it.
        const placed = await now.land(file, { ...box, asIs }, box.kind === 'video' && !asIs && !box.regen, task.signal);
        setTakes((all) => ({ ...all, [placed]: { ...keep, files: [file], models: [asIs ? 'your picture' : model ?? ''], shown: 0 } }));
        if (box.regen) regenLanded(box.regen, placed);
      }
      work.current.delete(id);
      setBoxes((list) => list.filter((b) => b.id !== id));
    } catch (error) {
      work.current.delete(id);
      if (task.signal.aborted || aborted(error)) return;
      update(id, { state: 'failed', progress: null, error: errorText(error), ...(model && { model }) });
    }
  };

  /** A click on a clip's take number: the next take plays in its place. */
  const nextTake = async (clipId: string) => {
    const info = takes[clipId];
    if (!info || info.files.length < 2) return;
    const shown = (info.shown + 1) % info.files.length;
    const placed = await latest.current.flip(clipId, info.files[shown], Boolean(regenMarkOf(clipId).regen));
    if (!placed) return;
    setTakes(({ [clipId]: _, ...rest }) => ({ ...rest, [placed]: { ...info, shown } }));
    renameRegenClip(clipId, placed);
  };

  /* ---- dragging a box along or by an edge ---- */
  const drag = useRef<{ id: string; edge: 'start' | 'end' | null; x: number; from: GenerateBox; moved: boolean } | null>(null);
  const snapped = (box: GenerateBox, edge: 'start' | 'end' | null, lane: LaneClock, x: number): GenerateBox => {
    if (!snapOn) return box;
    const perPx = Math.abs(lane.timeAt(x + 1) - lane.timeAt(x)) || 0.01;
    const marks = [0, now(), limit, ...clips.flatMap((c) => [c.start, videoInsertEnd(c, limit)]), ...held(box.id).flatMap((b) => [b.start, b.end])];
    const near = (t: number) => {
      let best: number | null = null;
      let gap = SNAP_PX * perPx;
      for (const m of marks) if (Math.abs(m - t) < gap) { gap = Math.abs(m - t); best = m; }
      return best;
    };
    const others = held(box.id);
    if (edge) {
      const at = near(edge === 'start' ? box.start : box.end);
      return at === null ? box : dragBox(box, edge, at - (edge === 'start' ? box.start : box.end), clips, others, limit);
    }
    const head = near(box.start);
    const tail = near(box.end);
    const dt = head !== null ? head - box.start : tail !== null ? tail - box.end : 0;
    return dt ? dragBox(box, null, dt, clips, others, limit) : box;
  };
  const handlers = (box: GenerateBox, edge: 'start' | 'end' | null, lane: LaneClock) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      if (box.state === 'running') return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { id: box.id, edge, x: e.clientX, from: box, moved: false };
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const from = drag.current;
      if (!from || from.id !== box.id || from.edge !== edge || box.retake) return;
      // A group read already keeps its stretch (its shots are known); Read again after moving it.
      if (box.regen?.shot === -1 && latest.current.regens.find((g) => g.id === box.regen?.group)?.state !== 'draft') return;
      if (!from.moved && Math.abs(e.clientX - from.x) < 3) return;
      from.moved = true;
      const dt = lane.timeAt(e.clientX) - lane.timeAt(from.x);
      const next = snapped(dragBox(from.from, edge, dt, clips, held(box.id), limit), edge, lane, e.clientX);
      update(box.id, { start: next.start, end: next.end });
    },
    onPointerUp: () => {
      const from = drag.current;
      drag.current = null;
      if (from?.id === box.id && !from.moved && edge === null) setOpen(box.id);
    },
    onLostPointerCapture: () => {
      drag.current = null;
    },
  });

  /** The boxes on one track, drawn in its lane. */
  const render = (track: number, lane: LaneClock) =>
    boxes
      .filter((box) => box.track === track && lane.onScreen(box.start, box.end))
      .map((box) => {
        const length = box.end - box.start;
        const running = box.state === 'running';
        const failed = box.state === 'failed';
        const suggested = box.state === 'suggested';
        const percent = box.progress?.percent;
        const group = box.regen ? regens.find((g) => g.id === box.regen?.group) : undefined;
        const step = group ? regenSteps[group.id] : '';
        const shotOf = group && box.regen && box.regen.shot >= 0 ? `Shot ${box.regen.shot + 1}/${group.shots.length} · ` : '';
        const label = group && box.regen?.shot === -1 && !running
          ? step
            ? `${step}…`
            : group.state === 'read'
              ? `Regenerate in ${group.language} · ${group.shots.length} shot${group.shots.length === 1 ? '' : 's'}`
              : group.error
                ? `Reading didn't work · click for more`
                : `Regenerate in ${group.language} · ${length.toFixed(1)} s`
          : shotOf + (running
          ? `${box.progress?.text ?? 'Working'}${percent != null ? ` ${Math.round(percent)}%` : ''}`
          : failed
            ? `${explainGenerationError(box.error, box.kind, box.model).title} · click for more`
            : suggested
              ? box.reason || 'Suggested'
              : box.retake
                ? 'Generate again'
                : box.accepted
                  ? `Accepted · ${length.toFixed(1)} s`
                  : `Generate · ${length.toFixed(1)} s`);
        return (
          <div
            key={box.id}
            data-gen-box={box.id}
            data-no-gap=""
            onDoubleClick={(e) => e.stopPropagation()}
            className={`absolute top-1 bottom-1 z-20 rounded-[3px] pointer-events-auto touch-none select-none flex items-center overflow-hidden text-[11px] ${
              running
                ? 'border border-indigo-400/70 text-indigo-100 cursor-default'
                : failed
                  ? 'border border-dashed border-rose-400 bg-rose-500/15 text-rose-200 cursor-pointer'
                  : suggested
                    ? `border-[1.5px] border-dashed text-amber-100 cursor-pointer ${open === box.id ? 'border-amber-300 bg-amber-500/25' : 'border-amber-400/70 bg-amber-500/10 hover:bg-amber-500/20'}`
                    : `border-[1.5px] border-dashed text-indigo-100 cursor-pointer ${open === box.id ? 'border-indigo-300 bg-indigo-500/25' : 'border-indigo-400/80 bg-indigo-500/12 hover:bg-indigo-500/20'}`
            } ${box.retake && !running ? 'bg-[#1c2040]' : ''}`}
            style={{
              left: `${lane.pct(box.start)}%`,
              width: `${lane.pct(box.end) - lane.pct(box.start)}%`,
              // Solid under the stripes: a new take's box covers its clip's name.
              ...(running && { background: 'repeating-linear-gradient(135deg, rgba(99,102,241,.32) 0 8px, rgba(99,102,241,.14) 8px 16px), #171a30' }),
            }}
            title={
              running
                ? `${box.kind === 'image' ? 'Image' : 'Video'}${box.model ? ` with ${box.model}` : ''}: ${box.prompt}. Keep editing; the clip lands here when it is ready.`
                : failed
                  ? (() => {
                      const problem = explainGenerationError(box.error, box.kind, box.model);
                      return `${problem.title}. ${problem.fix}`;
                    })()
                  : suggested
                    ? `Visual Director: ${box.reason || 'a picture would help here'}. Click to see the prompt, then Accept or Skip.`
                    : 'Click to write what to make · drag to move · drag an edge to change the length'
            }
            {...handlers(box, null, lane)}
          >
            {!running && !box.retake && (
              <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1.5 bg-indigo-400/70 hover:bg-indigo-300" style={{ cursor: TRIM_START_CURSOR }} {...handlers(box, 'start', lane)} />
            )}
            <span className="flex-1 min-w-0 flex items-center gap-1.5 px-2.5 truncate">
              {running ? <LoaderCircle className="shrink-0 w-3 h-3 animate-spin" aria-hidden="true" /> : suggested ? <Clapperboard className="shrink-0 w-3 h-3" aria-hidden="true" /> : box.accepted ? <Check className="shrink-0 w-3 h-3" aria-hidden="true" /> : box.kind === 'video' ? <Film className="shrink-0 w-3 h-3" aria-hidden="true" /> : <ImageIcon className="shrink-0 w-3 h-3" aria-hidden="true" />}
              <span className="truncate">{label}</span>
            </span>
            {(running || failed) && (
              <button
                type="button"
                aria-label={running ? 'Stop generating' : 'Remove the box'}
                title={running ? 'Stop: the box goes and nothing is placed' : 'Remove the box'}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => drop(box.id)}
                className="shrink-0 grid place-items-center w-5 h-full hover:bg-black/30 cursor-default"
              >
                <X className="w-3 h-3" />
              </button>
            )}
            {!running && !box.retake && (
              <span aria-hidden="true" className="absolute inset-y-0 right-0 w-1.5 bg-indigo-400/70 hover:bg-indigo-300" style={{ cursor: TRIM_END_CURSOR }} {...handlers(box, 'end', lane)} />
            )}
            {running && percent != null && <span aria-hidden="true" className="absolute left-0 bottom-0 h-[3px] bg-indigo-300" style={{ width: `${percent}%` }} />}
          </div>
        );
      });

  /** On a generated clip's name band: its take number (click for the next) and ↻ to generate again. */
  const badge = (clip: VideoInsert) => {
    const info = takes[clip.id];
    if (!info) return null;
    const busy = boxes.some((box) => box.retake === clip.id && box.state === 'running');
    return (
      <span className="relative z-10 self-start shrink-0 h-[15px] px-0.5 flex items-center gap-0.5 bg-violet-800" onPointerDown={(e) => e.stopPropagation()}>
        {info.files.length > 1 && (
          <button
            type="button"
            title={`Take ${info.shown + 1} of ${info.files.length}${info.models?.[info.shown] ? ` · made with ${info.models[info.shown]}` : ''}: click for the next`}
            onClick={() => void nextTake(clip.id)}
            className="rounded px-1 text-[9.5px] font-semibold leading-[14px] bg-black/50 text-indigo-200 hover:bg-black/70 cursor-default"
          >
            {info.shown + 1}/{info.files.length}
          </button>
        )}
        <button
          type="button"
          aria-label="Generate again"
          title={busy ? 'A new take is being made' : `Generate again: a new take in this place, the old ones kept${info.models?.[info.shown] ? ` · this one was made with ${info.models[info.shown]}` : ''}`}
          disabled={busy}
          onClick={() => generateAgain(clip)}
          className="grid place-items-center w-4 h-[14px] rounded bg-black/50 text-indigo-200 hover:bg-black/70 disabled:opacity-50 cursor-default"
        >
          <RotateCw className={`w-2.5 h-2.5 ${busy ? 'animate-spin' : ''}`} />
        </button>
      </span>
    );
  };

  const openBox = boxes.find((box) => box.id === open && box.state !== 'running') ?? null;
  const openGroup = openBox?.regen?.shot === -1 ? regens.find((g) => g.id === openBox.regen?.group) : undefined;
  const pageGroup = regenPage ? regens.find((g) => g.id === regenPage) : undefined;
  const regenWindows = (
    <>
      {openBox && openGroup &&
        createPortal(
          <RegenForm
            key={openBox.id}
            boxId={openBox.id}
            group={openGroup.state === 'draft' ? { ...openGroup, start: openBox.start, end: openBox.end } : openGroup}
            step={regenSteps[openGroup.id] ?? ''}
            videoModel={videoGateway ? videoGateway.model : null}
            gap={videoGateway ? videoGateway.gap : null}
            onChange={(patch) => updateGroup(openGroup.id, patch)}
            onShot={(n, patch) => updateShot(openGroup.id, n, patch)}
            onRead={() => void readGroup(openGroup)}
            onMake={() => makeGroup(openGroup.id)}
            onOpenPage={() => {
              setOpen(null);
              setRegenPage(openGroup.id);
            }}
            onRemove={() => drop(openBox.id)}
            onClose={() => setOpen(null)}
          />,
          document.body
        )}
      {pageGroup &&
        createPortal(
          <RegenPage
            group={pageGroup}
            step={regenSteps[pageGroup.id] ?? ''}
            videoModel={videoGateway ? videoGateway.model : null}
            gap={videoGateway ? videoGateway.gap : null}
            status={(n) => shotStatus(pageGroup, n)}
            source={regenerate?.source(pageGroup.source) ?? null}
            clipFile={(id) => regenerate?.clipFile(id)}
            onChange={(patch) => updateGroup(pageGroup.id, patch)}
            onShot={(n, patch) => updateShot(pageGroup.id, n, patch)}
            onRead={() => void readGroup(pageGroup)}
            onMake={() => makeGroup(pageGroup.id)}
            onRedo={(n) => redoShot(pageGroup.id, n)}
            onUseOriginal={(n) => useOriginal(pageGroup.id, n)}
            onClose={() => setRegenPage(null)}
          />,
          document.body
        )}
    </>
  );
  const popover = openGroup
    ? regenWindows
    : openBox
    ? createPortal(
        <GenerateForm
          key={openBox.id}
          box={openBox}
          canUseFrame={Boolean(frameAt)}
          pictureSize={stillSize(pictureSize) ?? null}
          board={board}
          onAccept={() => accept(openBox.id)}
          onSkip={() => skip(openBox.id)}
          onChange={(patch) => update(openBox.id, patch)}
          onGenerate={() => void run(openBox.id)}
          onRemove={() => drop(openBox.id)}
          onClose={() => {
            setOpen(null);
            // A retake box nobody wrote in goes away again; a box in a gap stays as a held spot.
            if (openBox.retake && openBox.state === 'draft') drop(openBox.id);
          }}
        />,
        document.body
      )
    : regenWindows;

  const runningCount = boxes.filter((box) => box.state === 'running').length;
  const boardPanel = boardOpen
    ? createPortal(
        <ReferenceBoardPanel
          board={board}
          reading={reading}
          onAdd={addRefs}
          onRole={setRefRole}
          onRemove={removeRef}
          onBible={setBible}
          onRead={() => void readRefs()}
          onClose={() => setBoardOpen(false)}
        />,
        document.body
      )
    : null;
  return {
    /** Visual Director. */
    director: {
      available: Boolean(director),
      planning,
      suggest: (amount?: Density, wanted?: DirectorWant) => void suggest(amount, wanted),
      want,
      setWant,
      density,
      setDensity,
      titles: titleSpots,
      acceptTitle,
      skipTitle,
      /** The pictures suggested or accepted, in time order, for the Suggestions panel. */
      pictures: boxes
        .filter((box) => !box.retake && !box.regen && (box.state === 'suggested' || box.reason || box.accepted))
        .sort((a, b) => a.start - b.start),
      acceptBox: accept,
      skipBox: skip,
      makeAll,
      suggestedCount: boxes.filter((box) => box.state === 'suggested').length,
      acceptedCount: acceptedBoxes.length,
      generateAccepted,
      clearSuggestions,
      board,
      boardOpen,
      toggleBoard: () => setBoardOpen((was) => !was),
      boardPanel,
    },
    /** Regenerate in the dub language. */
    regen: {
      language: regenerate?.language ?? '',
      start: startRegen,
      /** The page of the group a regenerated clip belongs to, if it does. */
      pageFor: (clipId: string) => regens.find((g) => g.source === clipId || g.shots.some((s) => s.clipId === clipId))?.id ?? null,
      openPage: (groupId: string) => setRegenPage(groupId),
    },
    boxes,
    /** Room the boxes hold on their tracks. */
    held: held(),
    addInGap,
    addAtPlayhead,
    render,
    badge,
    /** Every file made for a generated clip's spot, the shown one first. */
    filesOf: (id: string): File[] => {
      const info = takes[id];
      return info ? [info.files[info.shown], ...info.files.filter((_, n) => n !== info.shown)] : [];
    },
    popover,
    runningCount,
    /** Whether a track has boxes (its empty-lane hint hides). */
    hasBoxes: (track: number) => boxes.some((box) => box.track === track),
  };
};

/** What Regenerate needs from Video edit. */
export interface RegenerateHost {
  /** The dub language. */
  language: string;
  /** The picture's width over its height, for placing words. */
  aspect: number;
  /** Where V1 ('v1') or a clip (its id) plays from; null when it is gone. */
  source: (from: string) => StretchSource | null;
  /** Adds texts and takes texts away (by id) in one change. */
  onTexts: (add: TextItem[], remove: string[]) => void;
  removeClip: (id: string) => void;
  clipFile: (id: string) => File | undefined;
}

/* ---------- the small form on a box ---------- */

interface GatewayInfo {
  /** '' when the gateway for this kind is set, else what to set. */
  gap: string;
  /** The model it uses; '' when none is set. */
  model: string;
}
/** The gateway's own model list per kind, asked once a minute at most. */
const modelLists = new Map<GenerationProfile, { at: number; ask: Promise<string[]> }>();
const gatewayModels = (kind: GenerationProfile): Promise<string[]> => {
  const known = modelLists.get(kind);
  if (known && Date.now() - known.at < 60_000) return known.ask;
  const ask = getGenerationModels(kind, new AbortController().signal).then(
    (r) => r.models,
    () => {
      modelLists.delete(kind);
      return [] as string[];
    }
  );
  modelLists.set(kind, { at: Date.now(), ask });
  return ask;
};

/**
 * Which model makes this one: the one in API settings, or any other the
 * gateway offers, picked here for this box only. Models whose names say they
 * make the other kind are left out; unknown names come under Other.
 */
const ModelPick: React.FC<{ kind: GenerationProfile; saved: string; value: string; onChange: (model: string) => void }> = ({ kind, saved, value, onChange }) => {
  const [list, setList] = useState<string[] | null>(null);
  useEffect(() => {
    let live = true;
    setList(null);
    gatewayModels(kind).then((models) => live && setList(models));
    return () => {
      live = false;
    };
  }, [kind]);
  // Only models whose names say they make this kind: a chat model listed by the same gateway makes no pictures.
  const { fit } = modelsFor(list ?? [], kind);
  const options: SelectOption[] = [
    { value: '', label: saved ? `API settings: ${saved}` : 'API settings (not set)', group: 'Default' },
    ...fit.filter((m) => m !== saved).map((m) => ({ value: m, label: m, group: kind === 'image' ? 'Image models' : 'Video models' })),
  ];
  if (value && !options.some((o) => o.value === value)) options.push({ value, label: value, group: 'Other' });
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[11px] text-slate-500">Model</span>
      <Select
        size="sm"
        value={value}
        onChange={onChange}
        options={options}
        ariaLabel={`${kind === 'image' ? 'Image' : 'Video'} model for this box`}
        rememberAs={`generate-model-${kind}`}
        className="min-w-0 flex-1"
        placeholder={list === null ? 'Loading models…' : 'Choose a model'}
        title={list !== null && fit.length === 0 ? `The gateway lists no ${kind} model by name: add one there, or set it in API settings.` : undefined}
      />
    </div>
  );
};

const readiness = new Map<GenerationProfile, { at: number; ask: Promise<GatewayInfo> }>();
/** The gateway's model for `kind`, and what is missing. Asked again after 20 s, so a model changed in API settings shows. */
const gatewayInfo = (kind: GenerationProfile): Promise<GatewayInfo> => {
  const known = readiness.get(kind);
  if (known && Date.now() - known.at < 20_000) return known.ask;
  const ask = getMediaGenerationSettings(kind, new AbortController().signal).then(
    (s) => {
      const model = (kind === 'image' ? s.imageModel : s.videoModel)?.trim() ?? '';
      if (s.url && model) return { gap: '', model };
      readiness.delete(kind);
      return { gap: `Set ${s.url ? `a ${kind} model` : `the ${kind} gateway address and model`} in API settings → ${kind === 'image' ? 'Image' : 'Video'} generation.`, model };
    },
    (error) => {
      readiness.delete(kind);
      return { gap: errorText(error), model: '' };
    }
  );
  readiness.set(kind, { at: Date.now(), ask });
  return ask;
};

const GenerateForm: React.FC<{
  box: GenerateBox;
  canUseFrame: boolean;
  pictureSize: { width: number; height: number } | null;
  board: ReferenceBoard;
  onAccept: () => void;
  onSkip: () => void;
  onChange: (patch: Partial<GenerateBox>) => void;
  onGenerate: () => void;
  onRemove: () => void;
  onClose: () => void;
}> = ({ box, canUseFrame, pictureSize, board, onAccept, onSkip, onChange, onGenerate, onRemove, onClose }) => {
  const suggested = box.state === 'suggested';
  const ref = board.refs.find((r) => r.id === box.refId) ?? null;
  const asIs = ref?.role === 'asis';
  const panel = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const prompt = useRef<HTMLTextAreaElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const [gap, setGap] = useState<string | null>(null);
  const [models, setModels] = useState<Partial<Record<GenerationProfile, GatewayInfo>>>({});
  const length = box.end - box.start;

  // Into the prompt once open: after the click that opened it, which the timeline answers by taking the focus.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const field = prompt.current;
      if (!field || document.activeElement === field) return;
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
    }, 30);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    let live = true;
    setGap(null);
    gatewayInfo(box.kind).then((info) => live && setGap(info.gap));
    return () => {
      live = false;
    };
  }, [box.kind]);
  // Both models, each on its own line, so it is plain which one makes what.
  useEffect(() => {
    let live = true;
    (['image', 'video'] as const).forEach((kind) => gatewayInfo(kind).then((info) => live && setModels((was) => ({ ...was, [kind]: info }))));
    return () => {
      live = false;
    };
  }, []);

  // Kept over its box while the timeline scrolls and zooms: above it, or under it near the top of the screen.
  useLayoutEffect(() => {
    let frame = 0;
    const follow = () => {
      const anchor = document.querySelector(`[data-gen-box="${CSS.escape(box.id)}"]`)?.getBoundingClientRect();
      const height = panel.current?.offsetHeight ?? 260;
      const width = panel.current?.offsetWidth ?? 380;
      if (anchor) {
        const above = anchor.top - height - 8;
        const top = above >= 8 ? above : Math.min(window.innerHeight - height - 8, anchor.bottom + 8);
        const left = Math.max(8, Math.min(window.innerWidth - width - 8, anchor.left + Math.min(anchor.width, 120) / 2 - 40));
        setPlace((was) => (was && Math.abs(was.left - left) < 0.5 && Math.abs(was.top - top) < 0.5 ? was : { left, top }));
      }
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [box.id]);

  // A press anywhere else closes the form; the box stays where it is.
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (panel.current?.contains(target) || target?.closest?.(`[data-gen-box="${CSS.escape(box.id)}"]`)) return;
      onClose();
    };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, [box.id, onClose]);

  // A picture used as it is needs no gateway and no prompt.
  // A model picked here stands in for a model missing from API settings (the gateway address is still needed).
  const modelGapFilled = Boolean(box.pick) && gap !== null && /^Set a (image|video) model/.test(gap);
  const ready = asIs || ((gap === '' || modelGapFilled) && box.prompt.trim().length > 0);
  return (
    <div
      ref={panel}
      role="dialog"
      aria-label="Generate a clip here"
      className="fixed z-[90] w-[380px] rounded-xl border border-slate-700 bg-[#15171d] shadow-2xl shadow-black/60 text-[12px] text-slate-200"
      style={place ? { left: place.left, top: place.top } : { left: 0, top: 0, visibility: 'hidden' }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-800 text-slate-400">
        <span className={`font-semibold ${suggested ? 'text-amber-200 inline-flex items-center gap-1' : 'text-slate-100'}`}>
          {suggested && <Clapperboard className="w-3 h-3" aria-hidden="true" />}
          {suggested ? 'Suggested' : box.retake ? 'Generate again' : 'Generate'}
        </span>
        <span className="font-mono text-[11px] tabular-nums truncate">
          V{box.track} · {formatTimecode(box.start)} → {formatTimecode(box.end)}
        </span>
        <span className="ml-auto font-mono text-[11px] tabular-nums">{length.toFixed(1)} s</span>
      </div>
      <form
        className="grid gap-2.5 px-3 py-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onGenerate();
        }}
      >
        <div className="flex items-center gap-2">
          <div role="group" aria-label="What to make" className="inline-flex rounded-md border border-slate-700 overflow-hidden">
            {(['image', 'video'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                aria-pressed={box.kind === kind}
                onClick={() => onChange({ kind, pick: kind === box.kind ? box.pick : undefined })}
                className={`h-6 px-3 inline-flex items-center gap-1.5 ${box.kind === kind ? 'bg-indigo-500/25 text-indigo-100' : 'text-slate-400 hover:bg-slate-800'}`}
              >
                {kind === 'image' ? <ImageIcon className="w-3 h-3" aria-hidden="true" /> : <Film className="w-3 h-3" aria-hidden="true" />}
                {kind === 'image' ? 'Image' : 'Video'}
              </button>
            ))}
          </div>
          {pictureSize && (
            <span className="ml-auto text-[11px] text-slate-500" title="The timeline's picture: a still is cropped to fill it">
              {pictureSize.width} × {pictureSize.height}
            </span>
          )}
        </div>
        {!asIs && (
          <dl aria-label="Models" className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5 rounded-md bg-black/20 px-2 py-1.5 text-[11px]">
            {(['image', 'video'] as const).map((kind) => {
              const info = models[kind];
              const on = box.kind === kind;
              return (
                <React.Fragment key={kind}>
                  <dt className={on ? 'text-slate-300' : 'text-slate-500'}>{kind === 'image' ? 'Image model' : 'Video model'}</dt>
                  <dd
                    className={`truncate font-mono ${!info ? 'text-slate-600' : !info.model ? 'text-amber-300/80' : on ? 'text-indigo-200' : 'text-slate-500'}`}
                    title={info?.model ? `${kind === 'image' ? 'Images' : 'Videos'} are made with ${info.model} · change it in API settings → ${kind === 'image' ? 'Image' : 'Video'} generation` : undefined}
                  >
                    {!info ? '…' : info.model || 'not set'}
                  </dd>
                </React.Fragment>
              );
            })}
          </dl>
        )}
        {!asIs && (
          <ModelPick kind={box.kind} saved={models[box.kind]?.model ?? ''} value={box.pick ?? ''} onChange={(pick) => onChange({ pick: pick || undefined })} />
        )}
        {box.reason && (
          <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-200">Why here: {box.reason}</p>
        )}
        <textarea
          ref={prompt}
          value={box.prompt}
          maxLength={8000}
          rows={3}
          placeholder="What to show: the scene, the light, how the camera moves"
          onChange={(e) => onChange({ prompt: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              if (ready) onGenerate();
            }
          }}
          className="w-full resize-none rounded-lg border border-slate-700 bg-[#0e1015] px-2.5 py-2 text-[12.5px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-400"
        />
        {!box.retake && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-500">Placement</span>
            <div role="group" aria-label="Where it sits" className="inline-flex rounded-md border border-slate-700 overflow-hidden">
              {(['full', 'pip', 'overlay'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={(box.placement ?? 'full') === p}
                  onClick={() => onChange({ placement: p })}
                  title={p === 'full' ? 'Covers the picture' : p === 'pip' ? 'A small window top right; the face stays' : 'A card over the middle'}
                  className={`h-6 px-2.5 ${(box.placement ?? 'full') === p ? 'bg-indigo-500/25 text-indigo-100' : 'text-slate-400 hover:bg-slate-800'}`}
                >
                  {PLACEMENT_LABEL[p]}
                </button>
              ))}
            </div>
          </div>
        )}
        {board.refs.length > 0 && !box.retake && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-500">Reference</span>
            <button
              type="button"
              aria-pressed={!ref}
              onClick={() => onChange({ refId: undefined })}
              className={`h-7 px-2 rounded-md border text-[11px] ${!ref ? 'border-indigo-400/70 bg-indigo-500/20 text-indigo-100' : 'border-slate-700 text-slate-400 hover:bg-slate-800'}`}
            >
              None
            </button>
            {board.refs.map((r) => (
              <button
                key={r.id}
                type="button"
                aria-pressed={ref?.id === r.id}
                onClick={() => onChange({ refId: r.id })}
                title={`${ROLE_LABEL[r.role]}${r.note ? `: ${r.note}` : ''}`}
                className={`relative h-7 w-11 rounded-md border overflow-hidden ${ref?.id === r.id ? 'border-indigo-300 ring-2 ring-indigo-400/40' : 'border-slate-700 opacity-80 hover:opacity-100'}`}
              >
                <img src={r.url} alt="" className="w-full h-full object-cover" />
                <span className="absolute inset-x-0 bottom-0 bg-black/70 text-[8.5px] leading-[11px] text-slate-200">{r.role === 'asis' ? 'as is' : r.role}</span>
              </button>
            ))}
          </div>
        )}
        {asIs && <p className="text-[11px] text-emerald-300">Your picture goes on screen as it is, the whole of it, with a slow push in. Nothing is generated.</p>}
        {box.kind === 'video' && !asIs && (
          <div className="flex flex-wrap items-center gap-1.5">
            {canUseFrame && !box.reference && (
              <button
                type="button"
                aria-pressed={box.useFrame}
                onClick={() => onChange({ useFrame: !box.useFrame })}
                title="The video starts from V1's picture at the box's start"
                className={`h-6 px-2 rounded-md border ${box.useFrame ? 'border-indigo-400/70 bg-indigo-500/20 text-indigo-100' : 'border-slate-700 text-slate-400 hover:bg-slate-800'}`}
              >
                Start from the frame at {formatTimecode(box.start)}
              </button>
            )}
            {box.reference ? (
              <span className="h-6 px-2 inline-flex items-center gap-1.5 rounded-md border border-indigo-400/70 bg-indigo-500/20 text-indigo-100 max-w-[220px]">
                <span className="truncate">{box.reference.name}</span>
                <button type="button" aria-label="Do not use this picture" onClick={() => onChange({ reference: null })} className="hover:text-white">
                  <X className="w-3 h-3" />
                </button>
              </span>
            ) : (
              <button type="button" onClick={() => picker.current?.click()} className="h-6 px-2 rounded-md border border-slate-700 text-slate-400 hover:bg-slate-800">
                Your picture…
              </button>
            )}
            <input
              ref={picker}
              type="file"
              hidden
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const file = e.currentTarget.files?.[0] ?? null;
                e.currentTarget.value = '';
                if (file && file.size <= 8 * 1024 * 1024) onChange({ reference: file });
              }}
            />
          </div>
        )}
        <p className={`text-[11px] leading-snug ${gap && !asIs && !modelGapFilled ? 'text-amber-300' : 'text-slate-400'}`}>
          {/* What is missing is said in the hint's own place, so Generate stays where it is */}
          {gap && !asIs && !modelGapFilled ? gap : <>
          {box.kind === 'image'
            ? `A still, exactly ${length.toFixed(1)} s${pictureSize ? ', cropped to fill the picture' : ''}.`
            : `Trimmed to ${length.toFixed(1)} s if it comes back longer; the rest stays as handle to drag out.`}
          {box.retake ? ' The clip keeps its old takes.' : ' Keep editing while it is made.'}
          </>}
        </p>
        {box.error && <ProblemNote raw={box.error} kind={box.kind} model={box.model} />}
        <div className="flex items-center gap-2 pt-0.5">
          {suggested ? (
            <>
              <button type="button" onClick={onSkip} className="h-7 px-2.5 rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800">
                Skip
              </button>
              <button type="button" onClick={onAccept} className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25">
                <Check className="w-3.5 h-3.5" aria-hidden="true" /> Accept
              </button>
            </>
          ) : (
            !box.retake && (
              <button type="button" onClick={onRemove} title="Remove the box" aria-label="Remove the box" className="grid place-items-center w-7 h-7 rounded-md text-slate-400 hover:text-rose-300 hover:bg-slate-800">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )
          )}
          <span className="ml-auto text-[11px] text-slate-500">Esc closes</span>
          <button
            type="submit"
            disabled={!ready}
            className="h-7 px-3 inline-flex items-center gap-1.5 rounded-md bg-indigo-600 text-white font-semibold hover:bg-indigo-500 disabled:opacity-50 disabled:hover:bg-indigo-600"
          >
            {box.state === 'failed' ? 'Try again' : asIs ? 'Place it' : suggested ? 'Generate now' : 'Generate'}
            <StableLabel at={gap === null && !asIs ? 1 : 0}>
              {[<kbd key="key" className="font-mono text-[10px] opacity-75">Enter</kbd>, <LoaderCircle key="wait" className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />]}
            </StableLabel>
          </button>
        </div>
      </form>
    </div>
  );
};

/* ---------- the reference board (Visual Director) ---------- */

const ReferenceBoardPanel: React.FC<{
  board: ReferenceBoard;
  reading: boolean;
  onAdd: (files: File[]) => void;
  onRole: (id: string, role: ReferenceScreen['role']) => void;
  onRemove: (id: string) => void;
  onBible: (bible: string) => void;
  onRead: () => void;
  onClose: () => void;
}> = ({ board, reading, onAdd, onRole, onRemove, onBible, onRead, onClose }) => {
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const unread = board.refs.some((r) => !r.note);

  // Ctrl + V: a picture on the clipboard joins the board.
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (!files.length) return;
      e.preventDefault();
      onAdd(files.map((f, n) => (f.name && f.name !== 'image.png' ? f : new File([f], `pasted-${Date.now()}-${n}.png`, { type: f.type }))));
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, [onAdd]);

  return (
    <div
      role="dialog"
      aria-label="Reference screens"
      className="fixed z-[90] right-4 top-16 w-[380px] max-h-[calc(100vh-6rem)] flex flex-col rounded-xl border border-slate-700 bg-[#15171d] shadow-2xl shadow-black/60 text-[12px] text-slate-200"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') onClose();
      }}
    >
      <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-800">
        <span className="font-semibold text-slate-100">Reference screens</span>
        <span className="text-[11px] text-slate-500">{board.refs.length} / {MAX_REFS} · this project</span>
        <button type="button" aria-label="Close" onClick={onClose} className="ml-auto grid place-items-center w-6 h-6 rounded-md text-slate-400 hover:bg-slate-800">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto grid gap-2 p-3 content-start">
        {board.refs.map((r) => (
          <div key={r.id} className="grid grid-cols-[86px_1fr] gap-2.5 p-2 rounded-lg border border-slate-800 bg-[#0e1015]">
            <img src={r.url} alt={r.file.name} className="w-[86px] h-[54px] object-cover rounded-md border border-slate-700" />
            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <div role="group" aria-label="What it is for" className="inline-flex rounded-md border border-slate-700 overflow-hidden">
                  {(['style', 'content', 'asis'] as const).map((role) => (
                    <button
                      key={role}
                      type="button"
                      aria-pressed={r.role === role}
                      title={ROLE_HINT[role]}
                      onClick={() => onRole(r.id, role)}
                      className={`h-6 px-2 text-[11px] ${r.role === role ? 'bg-indigo-500/25 text-indigo-100 font-semibold' : 'text-slate-400 hover:bg-slate-800'}`}
                    >
                      {ROLE_LABEL[role]}
                    </button>
                  ))}
                </div>
                <button type="button" aria-label={`Remove ${r.file.name}`} onClick={() => onRemove(r.id)} className="ml-auto grid place-items-center w-6 h-6 rounded-md text-slate-500 hover:text-rose-300 hover:bg-slate-800">
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
              <p className="mt-1 min-h-[45px] text-[11px] leading-snug text-slate-400 line-clamp-3">{r.note ? `AI saw: ${r.note}` : <span className="text-slate-500">{r.file.name} · not read yet</span>}</p>
            </div>
          </div>
        ))}
        <button
          type="button"
          onClick={() => picker.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            onAdd([...e.dataTransfer.files]);
          }}
          className={`rounded-lg border-[1.5px] border-dashed px-3 py-3 text-[11.5px] ${over ? 'border-indigo-400 bg-indigo-500/10 text-indigo-200' : 'border-slate-700 text-slate-500 hover:text-slate-300'}`}
        >
          Drop screenshots here · Ctrl + V · or click to pick
        </button>
        <input
          ref={picker}
          type="file"
          hidden
          multiple
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            const files = [...(e.currentTarget.files ?? [])];
            e.currentTarget.value = '';
            if (files.length) onAdd(files);
          }}
        />
        <div className="rounded-lg border border-slate-800 bg-[#0e1015] p-2.5 grid gap-1.5">
          <div className="flex items-center gap-2">
            <span className="text-[10.5px] uppercase tracking-wider font-semibold text-slate-500">Style bible</span>
            <span className="ml-auto text-[10.5px] text-slate-500">goes into every prompt</span>
          </div>
          <textarea
            value={board.bible}
            rows={4}
            maxLength={800}
            onChange={(e) => onBible(e.target.value)}
            placeholder="The look all pictures share: light, colour, mood, texture. Read the screens to have it written for you."
            className="w-full resize-none rounded-md border border-slate-700 bg-[#0b0d12] px-2 py-1.5 text-[12px] leading-relaxed text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-400"
          />
          {board.palette.length > 0 && (
            <div className="flex gap-1" aria-label="Palette">
              {board.palette.map((c) => (
                <span key={c} title={c} className="w-4 h-4 rounded border border-white/15" style={{ background: c }} />
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2 px-3 py-2 border-t border-slate-800">
        <span className="text-[11px] text-slate-500">{unread ? 'New screens: read them to update the notes.' : ' '}</span>
        <button
          type="button"
          disabled={!board.refs.length || reading}
          onClick={onRead}
          className="ml-auto h-7 px-3 inline-flex items-center gap-1.5 rounded-md bg-indigo-600 text-white font-semibold hover:bg-indigo-500 disabled:opacity-50"
        >
          {reading ? <LoaderCircle className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <ScanEye className="w-3.5 h-3.5" aria-hidden="true" />}
          {reading ? 'Reading…' : 'Read screens'}
        </button>
      </div>
    </div>
  );
};


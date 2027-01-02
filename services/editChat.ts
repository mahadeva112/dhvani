/*
 * Chat (Video edit's rail, docs/chat-box-mock.html, Mock A): the user says
 * what should be on the video; the model answers with steps
 * (server/lib/editChat.js), and here they become drafts: pictures on V2 and
 * up, ordinary texts, and animations (services/chatAnimation.ts). A picture is changed by sending the picture itself,
 * and every version of it stays.
 *
 * Nothing here touches the project. The drafts are laid over it for the
 * Viewer and the timeline, and go in together, as one step, when kept.
 */

import { apiBlob, apiJson } from './apiClient.ts';
import { ANIMATION_SECONDS, animationItem, animationName, canChange, SHORTEST_ANIMATION, withComp } from './chatAnimation.ts';
import { MAX_TAKES, takesOf, type ClipTake } from './clipTakes.ts';
import type { Comp } from './comp/model.ts';
import { formatSummary, type EditFormat } from './formats.ts';
import { aboutReady } from './readyFormats.ts';
import { applySay, fitToPicture, keepDraft, sayBase, sayNow, sayOptions, SayError } from './sayIt.ts';
import type { TextItem } from './textOverlay.ts';
import {
  clipTransform,
  dynamicZoomKeys,
  freeVideoTrack,
  insertTrack,
  keyBase,
  stillClip,
  STILL_FILE_SECONDS,
  transformAt,
  videoInsertEnd,
  withoutParams,
  type ClipTransform,
  type DynamicZoom,
  type VideoInsert,
  type VideoTracks,
} from './videoEdit.ts';

/* ---------- what is said, and what comes back ---------- */

export type ChatZoom = 'in' | 'out' | 'left' | 'right' | 'none';
export const CHAT_ZOOMS: { id: ChatZoom; label: string }[] = [
  { id: 'none', label: 'Still' },
  { id: 'in', label: 'Slowly closer' },
  { id: 'out', label: 'Slowly away' },
  { id: 'left', label: 'Gliding left' },
  { id: 'right', label: 'Gliding right' },
];
const DYNAMIC: Record<Exclude<ChatZoom, 'none'>, DynamicZoom> = { in: 'in', out: 'out', left: 'panLeft', right: 'panRight' };

export type ChatStep =
  | { do: 'picture'; name: string; prompt: string; zoom?: ChatZoom; start?: number; end?: number }
  | { do: 'edit'; of: string; name: string; prompt: string }
  | { do: 'move'; of: string; zoom?: ChatZoom; start?: number; end?: number }
  | { do: 'text'; of: string | null; change: Record<string, unknown>; start?: number; end?: number }
  /** An animation drawn, or (`of`) one changed; with no brief only its time changes. */
  | { do: 'animate'; of: string | null; name: string; brief: string; start?: number; end?: number }
  | { do: 'remove'; of: string }
  /** A format put on the whole video, and the user's words for its title. */
  | { do: 'format'; of: string; title?: string; sub?: string }
  | { do: 'formatOff' };
export interface ChatAnswer {
  reply: string;
  steps: ChatStep[];
  /** What was not done, in the user's words, and why. */
  not: string[];
  ask: string;
  /** Steps the app could not take. */
  lost: number;
}
export interface ChatLine {
  n: number;
  start: number;
  end: number;
  text: string;
}

/* ---------- the drafts ---------- */

/** One look of a picture. */
export interface PictureVersion {
  id: string;
  file: File;
  /** What it became: "Night". */
  name: string;
  /** The version it was made from. */
  from: string | null;
  /** What it was made from when that is no version of this picture: the video's own frame. */
  before?: File;
}
export interface PictureDraft {
  kind: 'picture';
  /** The clip's id: the project's own when it changes one. */
  id: string;
  versions: PictureVersion[];
  at: number;
  /** Where it sits; its file and movement come from the version and the zoom. */
  clip: VideoInsert;
  /** Null: it moves as its clip does. */
  zoom: ChatZoom | null;
  /** The project's clip it changes; null for a new one. */
  base: VideoInsert | null;
  /** Made from the video's own frame: the video stands still under it. */
  frame?: boolean;
}
export interface TextDraft {
  kind: 'text';
  id: string;
  item: TextItem;
  base: TextItem | null;
}
export type ChatDraft = PictureDraft | TextDraft;

const ms = (v: number) => Math.round(v * 1000) / 1000;
/** A start is never rounded past the playhead: what is made there must show there. */
const msDown = (v: number) => Math.floor(v * 1000 + 1e-6) / 1000;
/** The shortest a picture or text of the chat shows. */
const SHORTEST = 0.5;
/** How long something without a line shows. */
export const NO_LINE_SECONDS = 4;

/** The line spoken at `t`. */
export const lineAt = (lines: ChatLine[], t: number): ChatLine | null => lines.find((l) => t >= l.start - 0.001 && t < l.end) ?? null;

/** Where a step goes: the time it names, else the line at the playhead, else from the playhead on. */
export const spanFor = (step: { start?: number; end?: number }, lines: ChatLine[], playhead: number, length: number): { start: number; end: number } => {
  const given = typeof step.start === 'number' && Number.isFinite(step.start) ? step.start : null;
  const line = lineAt(lines, given ?? playhead);
  const last = Math.max(0, length - SHORTEST);
  const start = msDown(Math.min(Math.max(0, given ?? line?.start ?? playhead), last));
  const wish = typeof step.end === 'number' && Number.isFinite(step.end) && step.end > start ? step.end : line && line.end > start ? line.end : start + NO_LINE_SECONDS;
  return { start, end: ms(Math.max(start + SHORTEST, Math.min(wish, Math.max(length, start + SHORTEST)))) };
};

/** Where a new animation goes: as spanFor, but longer where no line is said, as it has to come, be read and go. */
export const animationSpan = (step: { start?: number; end?: number }, place: ChatPlace): { start: number; end: number } => {
  const span = spanFor(step, place.lines, place.playhead, place.length);
  const end = step.end !== undefined || lineAt(place.lines, step.start ?? place.playhead) ? span.end : ms(Math.min(Math.max(place.length, span.end), span.start + ANIMATION_SECONDS));
  if (end - span.start < SHORTEST_ANIMATION) throw new Error('There is no room for an animation there. Move the playhead back, or say from when to when.');
  return { start: span.start, end };
};
/** An animation's time changed by what was said: longer, shorter, or somewhere else. */
export const animationMoved = (item: TextItem, step: { start?: number; end?: number }, length: number): { start: number; end: number } => {
  const start = ms(Math.min(Math.max(0, step.start ?? item.start), Math.max(0, length - SHORTEST_ANIMATION)));
  const wish = step.end !== undefined && step.end > start ? step.end : step.start !== undefined ? start + item.end - item.start : item.end;
  return { start, end: ms(Math.max(start + SHORTEST_ANIMATION, Math.min(wish, Math.max(length, start + SHORTEST_ANIMATION)))) };
};
/** An animation as a draft; `on`: the one it changes, `base` what the project has of that one. */
export const animationDraft = (comp: Comp, span: { start: number; end: number }, length: number, on: TextItem | null, base: TextItem | null): TextDraft => {
  const item = on ? { ...withComp(on, comp), ...span } : animationItem(comp, span.start, span.end, length);
  return { kind: 'text', id: item.id, item, base };
};

/** The clip a picture draft is now: the version's picture, with its movement over the clip's whole time. */
export const clipOf = (d: PictureDraft, limit: number): VideoInsert => {
  const { rendered: _r, ...clip } = d.clip;
  const made: VideoInsert = { ...clip, file: d.versions[d.at].file };
  if (d.zoom === null) return made;
  const from = made.start - keyBase(made);
  const keys = d.zoom === 'none' ? withoutParams(made.keys, ['zoom', 'x', 'y']) : dynamicZoomKeys(made.keys, clipTransform(made), from, from + videoInsertEnd(made, limit) - made.start, DYNAMIC[d.zoom]);
  return { ...made, keys: keys ?? undefined };
};

/** A picture over everything shown at its time, on a track with room that is not locked. */
export const placeOnTop = (clip: VideoInsert, clips: VideoInsert[], limit: number, tracks?: VideoTracks | null): VideoInsert => {
  const end = videoInsertEnd(clip, limit);
  const over = clips.filter((c) => c.id !== clip.id && c.start < end && videoInsertEnd(c, limit) > clip.start).reduce((top, c) => Math.max(top, insertTrack(c)), 1);
  const hidden = tracks?.hidden ?? [];
  return { ...clip, track: freeVideoTrack(clip, clips, limit, over + 1, [...(tracks?.locked ?? []), ...hidden]) };
};

const isPicture = (d: ChatDraft): d is PictureDraft => d.kind === 'picture';

/** The project's clips with the drafts laid over them. */
export const clipsWithDrafts = (drafts: ChatDraft[], clips: VideoInsert[], limit: number): VideoInsert[] => {
  const made = new Map(drafts.filter(isPicture).map((d) => [d.id, clipOf(d, limit)]));
  if (made.size === 0) return clips;
  return [...clips.filter((c) => !made.has(c.id)), ...made.values()];
};
/** The project's texts with the drafts laid over them. */
export const textsWithDrafts = (drafts: ChatDraft[], texts: TextItem[]): TextItem[] => {
  const made = new Map(drafts.flatMap((d) => (d.kind === 'text' ? [[d.id, d.item] as const] : [])));
  if (made.size === 0) return texts;
  return [...texts.filter((t) => !made.has(t.id)), ...made.values()];
};

/** Every version as a take of the one clip, so none is lost once it is kept. */
const withVersions = (clip: VideoInsert, d: PictureDraft): VideoInsert => {
  const take = (v: PictureVersion): ClipTake => ({ file: v.file, duration: STILL_FILE_SECONDS, from: 0, still: 'image' });
  const own = d.base ? takesOf(d.base) : null;
  // The first version of the project's own picture is that picture: it is among its takes already, or becomes the first.
  const fresh = d.base ? d.versions.slice(1) : d.versions;
  if (d.base && fresh.length === 0) return clip;
  if (!d.base && fresh.length < 2) return clip;
  const old: ClipTake[] = d.base ? (own?.list ?? [take(d.versions[0])]) : [];
  const playing = d.base ? (d.at === 0 ? (own?.at ?? 0) : old.length + d.at - 1) : d.at;
  let list = [...old, ...fresh.map(take)].map((t, n) => ({ t, n }));
  // More than a clip keeps: the earliest made in the chat go first, never the one that plays or the project's own.
  for (const e of [...list]) {
    if (list.length <= MAX_TAKES) break;
    if (e.n >= old.length && e.n !== playing) list = list.filter((x) => x !== e);
  }
  return { ...clip, takes: { list: list.map((x) => x.t), at: list.findIndex((x) => x.n === playing) } };
};

const same = (a: unknown, b: unknown) => a === b || (!(a instanceof File) && !(b instanceof File) && JSON.stringify(a ?? null) === JSON.stringify(b ?? null));

/**
 * The drafts put into the project as it is now. What a draft did not change
 * stays as it is there; a new picture is placed again, in case something was
 * put in its place meanwhile.
 */
export const keepDrafts = (drafts: ChatDraft[], clips: VideoInsert[], texts: TextItem[], limit: number, tracks?: VideoTracks | null): { clips: VideoInsert[]; texts: TextItem[] } => {
  let nextClips = clips;
  let nextTexts = texts;
  for (const d of drafts) {
    if (d.kind === 'text') {
      nextTexts = keepDraft(nextTexts, d.item, d.base);
      continue;
    }
    const made = withVersions(clipOf(d, limit), d);
    const there = d.base ? nextClips.find((c) => c.id === d.id) : undefined;
    if (there && d.base) {
      const was = d.base as unknown as Record<string, unknown>;
      const now = made as unknown as Record<string, unknown>;
      const patch = Object.fromEntries(Object.keys({ ...was, ...now }).filter((k) => !same(was[k], now[k])).map((k) => [k, now[k]]));
      const patched = { ...there, ...patch } as VideoInsert;
      nextClips = nextClips.map((c) => (c.id === d.id ? patched : c));
    } else nextClips = [...nextClips, placeOnTop(made, nextClips, limit, tracks)];
  }
  return { clips: nextClips, texts: nextTexts };
};

/* ---------- the steps made into drafts ---------- */

/** Where the chat's steps are laid out. */
export interface ChatPlace {
  clips: VideoInsert[];
  texts: TextItem[];
  tracks?: VideoTracks | null;
  /** The end of the timeline. */
  length: number;
  aspect: number;
  playhead: number;
  lines: ChatLine[];
}

export const newPicture = (file: File, name: string, step: { zoom?: ChatZoom; start?: number; end?: number }, drafts: ChatDraft[], place: ChatPlace, newId: () => string): PictureDraft => {
  const { start, end } = spanFor(step, place.lines, place.playhead, place.length);
  const clip = stillClip(newId(), file, start, 2, 'image', ms(end - start));
  const id = newId();
  return {
    kind: 'picture',
    id: clip.id,
    versions: [{ id, file, name, from: null }],
    at: 0,
    clip: placeOnTop(clip, clipsWithDrafts(drafts, place.clips, place.length), place.length, place.tracks),
    zoom: step.zoom ?? 'none',
    base: null,
  };
};

/** The video's own frame, changed: over the video for the line, the shape and place of the clip it was taken from. */
export const framePicture = (file: File, before: File, name: string, look: Partial<Pick<VideoInsert, 'transform' | 'crop'>>, drafts: ChatDraft[], place: ChatPlace, newId: () => string): PictureDraft => {
  const made = newPicture(file, name, { zoom: 'none' }, drafts, place, newId);
  return { ...made, zoom: null, frame: true, clip: { ...made.clip, ...look }, versions: [{ ...made.versions[0], before }] };
};

/** A picture of the project taken up to change: its first version is the picture as it is. */
export const pictureFrom = (clip: VideoInsert, newId: () => string): PictureDraft => ({
  kind: 'picture', id: clip.id, versions: [{ id: newId(), file: clip.file, name: 'As it was', from: null }], at: 0, clip, zoom: null, base: clip,
});

/** Another version, made from the one that shows; the ones after it stay too. */
export const addVersion = (d: PictureDraft, file: File, name: string, newId: () => string): PictureDraft => {
  const versions = [...d.versions, { id: newId(), file, name, from: d.versions[d.at].id }];
  return { ...d, versions, at: versions.length - 1 };
};

/** What the picture was before the version that shows: the version it came from, or the video's frame. */
export const beforeOf = (d: PictureDraft): File | null => {
  const now = d.versions[d.at];
  return d.versions.find((v) => v.id === now.from)?.file ?? now.before ?? null;
};

/** Its zoom, start or end changed; where it no longer has room on its track it goes to one above. */
export const movePicture = (d: PictureDraft, step: { zoom?: ChatZoom; start?: number; end?: number }, drafts: ChatDraft[], place: ChatPlace): PictureDraft => {
  const now = { start: d.clip.start, end: videoInsertEnd(d.clip, place.length) };
  const start = ms(Math.min(Math.max(0, step.start ?? now.start), Math.max(0, place.length - SHORTEST)));
  const wish = step.end !== undefined && step.end > start ? step.end : step.start !== undefined ? start + now.end - now.start : now.end;
  const end = ms(Math.max(start + SHORTEST, Math.min(wish, place.length)));
  const clip: VideoInsert = { ...d.clip, start, length: ms(end - start) };
  const others = clipsWithDrafts(drafts, place.clips, place.length).filter((c) => c.id !== d.id);
  const covered = others.some((c) => insertTrack(c) === insertTrack(clip) && c.start < end && videoInsertEnd(c, place.length) > start);
  return { ...d, zoom: step.zoom ?? d.zoom, clip: covered ? placeOnTop(clip, others, place.length, place.tracks) : clip };
};

/** A text step laid over a text, or over the line's own words for a new one. Throws SayError when it has no words to show. */
export const textFrom = (step: Extract<ChatStep, { do: 'text' }>, on: TextItem | null, drafts: ChatDraft[], place: ChatPlace, said: string): { item: TextItem; warn: string } => {
  const room = { length: place.length, aspect: place.aspect };
  const times = { ...(step.start !== undefined ? { start: step.start } : {}), ...(step.end !== undefined ? { end: step.end } : {}) };
  if (on) return applySay(on, { change: { ...step.change, ...times }, note: '', ask: '' }, said, room);
  const { start, end } = spanFor(step, place.lines, place.playhead, place.length);
  const shown = textsWithDrafts(drafts, place.texts);
  const base: TextItem = { ...sayBase(start, place.length, shown), start, end, text: lineAt(place.lines, start)?.text ?? '' };
  try {
    return applySay(base, { change: { ...step.change }, note: '', ask: '' }, said, room);
  } catch (err) {
    // Nothing but "put the words there" was asked: they go in as they are.
    if (err instanceof SayError && base.text) return { item: fitToPicture(base, place.aspect), warn: '' };
    throw err;
  }
};

/* ---------- a place marked on the picture ---------- */

/** Shares of the picture (0 to 1), from its left and top. */
export interface Mark {
  x: number;
  y: number;
  w: number;
  h: number;
}
const share = (v: number) => Math.min(1, Math.max(0, v));
export const cleanMark = (a: { x: number; y: number }, b: { x: number; y: number }): Mark | null => {
  const [x0, x1] = [share(Math.min(a.x, b.x)), share(Math.max(a.x, b.x))];
  const [y0, y1] = [share(Math.min(a.y, b.y)), share(Math.max(a.y, b.y))];
  // A click, not a place.
  return x1 - x0 < 0.015 || y1 - y0 < 0.015 ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};
/** A place marked on the frame as shares of a picture shown there, moved and zoomed as it is; null when it is off the picture. */
export const markOnPicture = (mark: Mark, at: Pick<ClipTransform, 'zoom' | 'x' | 'y'>, picture: number, frame: number): Mark | null => {
  // The picture fits inside the frame at zoom 1.
  const w = Math.min(1, picture / frame) * at.zoom;
  const h = Math.min(1, frame / picture) * at.zoom;
  const px = (v: number) => (v - 0.5 - at.x) / w + 0.5;
  const py = (v: number) => (v - 0.5 - at.y) / h + 0.5;
  return cleanMark({ x: px(mark.x), y: py(mark.y) }, { x: px(mark.x + mark.w), y: py(mark.y + mark.h) });
};
/** How a clip's picture is moved and zoomed at a time of the timeline. */
export const moveAt = (clip: VideoInsert, t: number) => transformAt(clipTransform(clip), clip.keys, t - keyBase(clip));
const pct = (v: number) => `${Math.round(v * 100)}%`;
/** The place in words, for the picture model. */
export const markWords = (m: Mark) => `from ${pct(m.x)} to ${pct(m.x + m.w)} across (left to right) and from ${pct(m.y)} to ${pct(m.y + m.h)} down (top to bottom)`;

/** Over this mean difference (0 to 255) outside the marked place, the model drew the whole picture anew: the two do not lie on each other. */
export const LINED_UP = 14;
/**
 * The change kept inside the marked place: outside it `edited` becomes
 * `original` again, over a soft edge. Both RGBA of one size; `edited` is
 * changed in place. False (and nothing changed) when the two do not line up,
 * where a cut-in patch would show its edge.
 */
export const keepOutside = (original: Uint8ClampedArray, edited: Uint8ClampedArray, width: number, height: number, mark: Mark): boolean => {
  // Room round the place: a shadow, or an edge drawn a little out.
  const soft = Math.max(4, Math.round(Math.min(width, height) * 0.03));
  const pad = Math.round(Math.max(mark.w * width, mark.h * height) * 0.12) + soft;
  const [x0, x1] = [mark.x * width - pad, (mark.x + mark.w) * width + pad];
  const [y0, y1] = [mark.y * height - pad, (mark.y + mark.h) * height + pad];
  /** Pixels past the place's edge; under 0 inside. */
  const past = (x: number, y: number) => Math.max(x0 - x, x - x1, y0 - y, y - y1);
  let sum = 0;
  let count = 0;
  const step = Math.max(1, Math.floor(Math.min(width, height) / 160));
  for (let y = 0; y < height; y += step)
    for (let x = 0; x < width; x += step) {
      if (past(x, y) < 0) continue;
      const i = (y * width + x) * 4;
      sum += (Math.abs(original[i] - edited[i]) + Math.abs(original[i + 1] - edited[i + 1]) + Math.abs(original[i + 2] - edited[i + 2])) / 3;
      count++;
    }
  if (count > 0 && sum / count > LINED_UP) return false;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const back = Math.min(1, Math.max(0, 1 + past(x, y) / soft));
      if (back === 0) continue;
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) edited[i + c] = edited[i + c] * (1 - back) + original[i + c] * back;
    }
  return true;
};

/* ---------- formats ---------- */

/** What the chat put on the whole video, under its reply. */
export interface ChatFormatPut {
  id: string;
  name: string;
  done: string[];
  /** Another one went on in its place, or it was taken off. */
  off?: boolean;
}
/** The format on the video while it is tried (services/formats.ts takeOffFormat takes it away again). */
export interface ChatFormatOn {
  id: string;
  name: string;
  /** Its title has no words yet. */
  noTitle: boolean;
}
/** A format as an AI picks it: its name, which videos it is for, and how it looks. */
export const formatForAi = (f: EditFormat) => ({ id: f.id, name: f.name, uses: f.uses, about: f.from === 'ready' ? aboutReady(f.id) : formatSummary(f), ...(f.from === 'ready' && { ready: true }) });

/* ---------- asking ---------- */

/** What the model may change, each with its id: the drafts, and the project's pictures and texts at the playhead or picked. */
export const chatThings = (drafts: ChatDraft[], place: ChatPlace, pickedId: string | null) => {
  const here = (start: number, end: number) => start <= place.playhead && place.playhead < end;
  const own = new Set(drafts.map((d) => d.id));
  const picture = (c: VideoInsert, more: object) => ({ id: c.id, kind: 'picture', start: ms(c.start), end: ms(videoInsertEnd(c, place.length)), ...more });
  const text = (t: TextItem, more: object) => ({ id: t.id, kind: 'text', name: t.text.replace(/\s+/g, ' ').slice(0, 80), start: ms(t.start), end: ms(t.end), now: sayNow(t), ...more });
  const animation = (t: TextItem, more: object) => ({ id: t.id, kind: 'animation', name: [...new Set([animationName(t), t.text.replace(/\s+/g, ' ')])].join(': ').slice(0, 120), start: ms(t.start), end: ms(t.end), ...more });
  const mark = (id: string) => (id === pickedId ? { picked: true } : {});
  return [
    ...drafts.map((d) =>
      d.kind === 'picture'
        ? picture(clipOf(d, place.length), { name: d.versions.map((v) => v.name).slice(0, d.at + 1).join(', then '), draft: true, ...(d.zoom ? { zoom: d.zoom } : {}), ...mark(d.id) })
        : (d.item.comp ? animation : text)(d.item, { draft: true, ...mark(d.id) })
    ),
    ...place.clips
      .filter((c) => c.still === 'image' && !own.has(c.id) && !place.tracks?.locked?.includes(insertTrack(c)) && (c.id === pickedId || here(c.start, videoInsertEnd(c, place.length))))
      .map((c) => picture(c, { name: c.file.name.replace(/\.[^.]+$/, ''), ...mark(c.id) })),
    ...place.texts.filter((t) => !own.has(t.id) && (t.comp ? canChange(t.comp) : !t.lottie && !t.icon && t.text.trim()) && (t.id === pickedId || here(t.start, t.end))).map((t) => (t.comp ? animation : text)(t, mark(t.id))),
  ].slice(0, 40);
};

export const askChat = (
  body: { say: string; before: { said: string; did: string }[]; drafts: ChatDraft[]; pickedId: string | null; frame: boolean; canFrame: boolean; marked: Mark | null; reference: boolean; /** Empty where none can be put on: a nested timeline. */ formats: EditFormat[]; formatOn: ChatFormatOn | null },
  place: ChatPlace,
  signal: AbortSignal
) => {
  const { drafts, pickedId, marked, formats, ...rest } = body;
  const line = lineAt(place.lines, place.playhead);
  const near = [...place.lines].sort((a, b) => Math.abs(a.start - place.playhead) - Math.abs(b.start - place.playhead)).slice(0, 9).filter((l) => l !== line).sort((a, b) => a.start - b.start);
  const { effects, animIn, animOut, loops, fontKinds } = sayOptions();
  return apiJson<ChatAnswer>('/edit-chat', {
    body: {
      ...rest,
      marked: marked ? markWords(marked) : '',
      formats: formats.map(formatForAi),
      things: chatThings(drafts, place, pickedId),
      line,
      lines: near,
      aspect: place.aspect,
      playhead: place.playhead,
      length: place.length,
      options: { effects, animIn, animOut, loops, fontKinds },
    },
    signal,
    retry: false,
  });
};

/** A picture made, or `picture` changed; pictures go as base64. */
export const askPicture = (body: { prompt: string; model?: string; aspect: number; picture?: string; reference?: string; marked?: string }, signal: AbortSignal) =>
  apiBlob('/edit-chat/picture', body, { signal, retry: false });

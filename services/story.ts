import type { BatchJob } from '../types';
import { faceFor } from './fontKinds.ts';
import { learnFrom, sizeFor, styleClips, styleLooks, styleText, type Box, type FilmState, type Learned, type Style } from './myStyle.ts';
import type { AudioFileRecord, AudioTrack, SyncEdits, SyncEditPart } from './syncEditModel.ts';
import { START_LOOK, lookStyle, superLookOf, type SuperLookId } from './superLooks.ts';
import { newTextItem, type TextItem } from './textOverlay.ts';
import { choosePlaces, type FrameRead, type TextRoom, type TextSpot } from './textPlace.ts';
import { addTimeline, freeName, switchTimeline, timelinesOf, type TimelineFields, type TimelineSlot } from './timelines.ts';
import { insertFrom, insertLength, mediaKey, videoInsertEnd, type VideoInsert } from './videoEdit.ts';
import { videoInsertClipKey } from './videoInsertAudio.ts';
import type { VideoLook } from './videoLooks.ts';

/*
 * Story (Video edit › AI tools): a film planned from raw footage
 * (server/lib/story.js), made into a timeline of its own. Everything in it is
 * an ordinary clip, sound or text, so the whole editor works on the draft at
 * once, and the timeline the user was on is never touched: Discard takes the
 * draft's timeline away, Keep leaves it as one of the project's.
 *
 * What the draft was made as is kept beside it (`base`), to see afterwards
 * what the user changed (services/myStyle.ts).
 */

export interface SpokenWord {
  text: string;
  start: number;
  end: number;
}
/** A stretch of the footage, as it was seen. */
export interface StoryLook {
  from: number;
  to: number;
  light: number;
  shake: number;
  /** A still of its middle, JPEG as base64. */
  still: string;
  what: string;
  /** Where the main subject is in the picture, 0–1. */
  x: number;
  y: number;
  speaker: boolean;
  use: boolean;
  why: string;
}
/** A file looked through once; kept with the project, so another film of it costs only its plan. */
export interface SeenFile {
  key: string;
  name: string;
  duration: number;
  width: number;
  height: number;
  sound: boolean;
  /** Said by the AI already; until then `what` is empty. */
  told: boolean;
  looks: StoryLook[];
  /** What is said in it; null until it is listened to. */
  words: SpokenWord[] | null;
  language?: string;
}
export type StoryWords = 'own' | 'ai' | 'none';
export interface StoryOptions {
  /** Seconds; 0 for as long as the footage is worth. */
  seconds: number;
  /** The video's own shape, or a tall film cut from it. */
  shape: 'source' | '9:16';
  words: StoryWords;
  /** The language of the words on screen; '' for as they are said. */
  language?: string;
  /** The design of the words on screen (services/superLooks.ts). */
  look?: SuperLookId;
  about: string;
}
export const STORY_START: StoryOptions = { seconds: 45, shape: 'source', words: 'ai', language: '', look: START_LOOK, about: '' };
/** The language and design last picked, for the next project's story too. */
const TEXT_KEY = 'dhvani.story.text';
export const lastTextChoice = (): Pick<StoryOptions, 'language' | 'look'> => {
  try {
    const { language, look } = JSON.parse(localStorage.getItem(TEXT_KEY) || '{}');
    return { ...(typeof language === 'string' && { language }), ...((look === 'plain' || superLookOf(look)) && { look }) };
  } catch {
    return {};
  }
};
export const keepTextChoice = ({ language, look }: Pick<StoryOptions, 'language' | 'look'>) => {
  try {
    localStorage.setItem(TEXT_KEY, JSON.stringify({ language, look }));
  } catch {
    // Kept with this project only.
  }
};
/** The length first offered for this much footage (seconds): never a film longer than what there is to cut. 0 is Auto. */
export const startSeconds = (footage: number): number => (footage <= 0 || footage > 50 ? STORY_START.seconds : footage > 22 ? 20 : 0);
/** What the project keeps of Story besides its timelines. */
export interface VideoStory {
  seen?: SeenFile[];
  options?: StoryOptions;
  /** Files of the Media bin left out of it (services/videoEdit.ts mediaKey). */
  out?: string[];
}

/** The film as the server planned it (server/lib/story.js readStory). */
export interface StoryPlan {
  title: string;
  parts: {
    role: string;
    why: string;
    voice: { file: string; from: number; to: number; text: string } | null;
    pictures: { file: string; look: string | null; from: number; seconds: number; speaker: boolean }[];
    /** `said`: the speaker's own words, when `words` are those in another language. */
    text: { words: string; key: string; ai: boolean; at: number; said?: string } | null;
  }[];
}

export interface StoryPart {
  id: string;
  role: string;
  why: string;
  clips: string[];
  /** What is heard in it; '' when only the picture speaks. */
  heard: string;
  /** Its text on the timeline. */
  text?: string;
  /** The words of it that carry it. */
  key?: string;
  /** Words the AI wrote, not on the picture until the user takes them. */
  offer?: string;
  /** What became of an offer. */
  offered?: 'used' | 'out';
}
/** Kept on a timeline made by Story (TimelineSlot.story). */
export interface StoryDraft {
  /** Films made of the same footage in one go: versions of each other. */
  group: string;
  version: number;
  /** The timeline Discard goes back to. */
  from: string;
  parts: StoryPart[];
  /** As it was made. */
  base: { texts: TextItem[]; clips: Pick<VideoInsert, 'id' | 'length' | 'dissolve' | 'dip' | 'wipe'>[]; looks: VideoLook[] };
  /** The plan it was made of, and by which files, to make it again with or without My style. */
  plan: StoryPlan;
  files: string[];
  shape: StoryOptions['shape'];
  /** My style was used. */
  mine: boolean;
  /** The design its texts were made in; absent on a draft from before there were any. */
  look?: SuperLookId;
  /** The texts the app found a place for, by what is in the picture, and that place. One moved by hand is the user's: it is left there. */
  auto?: Record<string, AutoPlace>;
  kept?: boolean;
}
export interface AutoPlace {
  x: number;
  y: number;
  /** Its size there, and what it is before it was brought down for the place. */
  size: number;
  full: number;
  /** The side its design sets it to. */
  side: TextRoom['side'];
  /** The user has set its size: it is never brought down. */
  own?: boolean;
}

export type StoryJob = Pick<BatchJob, 'videoTrim' | 'leadIn' | 'videoInserts' | 'videoTracks' | 'videoMix' | 'videoTexts' | 'videoFrame' | 'videoLooks' | 'videoCutFx' | 'videoTransform' | 'captionStyle' | 'syncEdits' | 'syncAudioTracks' | 'syncAudioFiles' | 'videoTimelines'>;
/** A text's size on the picture, in shares of it. */
export type MeasureText = (item: TextItem, aspect: number) => Pick<Box, 'w' | 'h'>;

const ms = (v: number) => Math.round(v * 1000) / 1000;
const NEAR = 0.02;
/** The film's width over its height. `source`: the project's own video, which a film in its own shape is as big as. */
export const aspectOf = (shape: StoryOptions['shape'], source: number) => (shape === '9:16' ? 9 / 16 : source > 0 ? source : 16 / 9);

/* ---------- names of the footage ---------- */

/** The files as the AI knows them: A, B, C…, their stretches A1, A2… */
export const fileLetter = (n: number) => String.fromCharCode(65 + n);
export const lookName = (file: number, look: number) => `${fileLetter(file)}${look + 1}`;

/** How many stills each file gets of `most` in all, by its length: at least one, a long one no more than the rest leave it. */
export const stillsFor = (durations: number[], most = 96): number[] => {
  const total = durations.reduce((n, d) => n + d, 0) || 1;
  // Short footage may be cut fast: room for a shot every second or so. A long take uses only what it needs of it.
  const want = durations.map((d) => Math.max(1, Math.min(Math.max(Math.ceil(d / 8) + 6, Math.min(24, Math.ceil(d * 0.8))), Math.floor((d / total) * most))));
  return want;
};

/** What is said in a stretch, for the AI to know its picture by. */
export const saidIn = (words: SpokenWord[] | null, from: number, to: number) =>
  (words ?? [])
    .filter((w) => w.start < to && w.end > from)
    .slice(0, 24)
    .map((w) => w.text)
    .join(' ');

/* ---------- a plan made into a timeline ---------- */

export interface StorySource {
  file: File;
  duration: number;
  width: number;
  height: number;
  /** Its sound, for the timeline; null when it has none. */
  sound: Pick<AudioFileRecord, 'id' | 'duration'> | null;
  looks: StoryLook[];
}

/**
 * How a clip lies in the frame: over all of it, with its subject inside. A
 * wide shot in a tall film shows only a slice of itself, so the slice is taken
 * where the subject is.
 */
export const fillFrame = (width: number, height: number, frame: number, subject: { x: number; y: number }): VideoInsert['transform'] => {
  const own = width > 0 && height > 0 ? width / height : frame;
  const zoom = Math.max(own / frame, frame / own);
  if (zoom < 1.01) return null;
  const slack = (zoom - 1) / 2;
  const move = (at: number) => ms(Math.min(slack, Math.max(-slack, (0.5 - at) * zoom)));
  return own > frame ? { zoom: ms(zoom), x: move(subject.x), y: 0 } : { zoom: ms(zoom), x: 0, y: move(subject.y) };
};

const voiceTrack = (group: string): AudioTrack => ({ id: `story:${group}:voice`, name: 'Voice', color: '#34d399', gainDb: 0, place: 'top' });
const soundTrack = (group: string): AudioTrack => ({ id: `story:${group}:place`, name: 'Sound of the place', color: '#38bdf8', gainDb: 0, place: 'top' });
/** The shortest rise and fall that keeps a cut in the sound from clicking. */
const SOFT = 0.02;
const soundPart = (key: string, start: number, from: number, to: number, soft = SOFT): SyncEditPart => ({ id: `${key}#0`, start: ms(start), from: ms(from), to: ms(to), rate: 1, gainDb: 0, fadeIn: soft, fadeOut: soft, muted: false });

/** A new super text as the app draws it before it knows the user's way. */
const plainText = (id: string, words: string, start: number, end: number, aspect: number): TextItem => {
  const face = faceFor('sans', words);
  return {
    ...newTextItem(start, end, id),
    text: words,
    start: ms(start),
    end: ms(end),
    size: sizeFor(7, aspect),
    font: face.font,
    bold: true,
    color: '#ffffff',
    effect: 'shadow',
    accent: '#000000',
    animIn: 'fade',
    animOut: 'fade',
    loop: 'none',
    animSeconds: 0.5,
    outSeconds: 0.3,
  };
};
const START_PLACE = { h: 'center', v: 'bottom', mx: 0, my: 0.09 } as const;

/** The widest a designed text may be, as a share of the picture. */
const WIDEST = 0.86;
/** The super text of a part: the words in the story's design, then the user's own way over it. */
export const superText = (id: string, words: string, key: string, span: { start: number; end: number }, style: Style, aspect: number, measure: MeasureText, look?: SuperLookId, /** Over shots that change fast. */ quick = false): TextItem => {
  const drawn: Style = { place: START_PLACE, ...lookStyle(look, words, key), ...style };
  // A short text is not half gone before it has come in.
  const motion = drawn.motion as Partial<TextItem> | undefined;
  // Word after word takes as long as it takes to read them; a whole block coming in is only waited for.
  if (look && !style.motion && motion?.animSeconds) drawn.motion = { ...motion, animSeconds: Math.min(motion.animSeconds * (quick ? 0.75 : 1), ms((span.end - span.start) * (motion.animIn === 'settle' ? 0.5 : 0.22))) };
  const made = (size?: number) => styleText(plainText(id, words, span.start, span.end, aspect), key, size ? { ...drawn, size } : drawn, aspect, (t) => measure(t, aspect));
  let item = made();
  // A design's key word is large: a long one is made to fit. A size the user has taught is theirs.
  if (typeof drawn.size !== 'number' || style.size !== undefined) return item;
  // Again while needed: smaller letters may break into other lines.
  let size = drawn.size;
  for (let i = 0; i < 6 && size > 2.5; i++) {
    const { w } = measure(item, aspect);
    if (w <= WIDEST) break;
    size = Math.max(2.5, (size * WIDEST) / w - 0.05);
    item = made(size);
  }
  return item;
};

/** The least time a text needs to be read in, where its part has it. */
const READ = 2;
/** When a part's text shows: from when its first word is said, a little sooner when too little of the part is left to read it in. */
const textSpan = (start: number, end: number, at: number) => {
  const last = end - 0.1;
  return { start: ms(Math.max(start + 0.1, Math.min(start + at - 0.05, last - READ))), end: ms(last) };
};
/** A text that would come in a blink after a cut (or before one) comes with it. */
const onCut = (span: { start: number; end: number }, cuts: number[]) => {
  const near = cuts.filter((t) => Math.abs(t - span.start) <= 0.25 && span.end - t >= 1).sort((a, b) => Math.abs(a - span.start) - Math.abs(b - span.start))[0];
  return near === undefined ? span : { ...span, start: ms(near) };
};

export interface MadeStory {
  fields: TimelineFields;
  parts: StoryPart[];
  base: StoryDraft['base'];
  seconds: number;
  auto?: StoryDraft['auto'];
}

/** The plan as a timeline: clips on V2, the voice and the sound of the place on tracks of their own, the texts over them. */
export const makeStory = (
  plan: StoryPlan,
  sources: Record<string, StorySource>,
  { group, shape, aspect, style, look, measure, dubbed, mix, newId }: { group: string; shape: StoryOptions['shape']; aspect: number; style: Style; look?: SuperLookId; measure: MeasureText; /** The project has a dub: it is silent on this timeline. */ dubbed: boolean; mix?: BatchJob['videoMix']; newId: () => string }
): MadeStory => {
  let clips: VideoInsert[] = [];
  const texts: TextItem[] = [];
  const sounds: SyncEdits = {};
  const parts: StoryPart[] = [];
  const used = new Set<string>();
  let at = 0;
  for (const p of plan.parts) {
    const start = at;
    const own: VideoInsert[] = [];
    for (const pic of p.pictures) {
      const src = sources[pic.file];
      if (!src) continue;
      const middle = pic.from + pic.seconds / 2;
      const shot = src.looks.find((l) => middle >= l.from && middle < l.to);
      const transform = fillFrame(src.width, src.height, aspect, shot ?? { x: 0.5, y: 0.5 });
      own.push({ id: newId(), file: src.file, duration: src.duration, start: ms(at), from: ms(pic.from), length: ms(pic.seconds), ...(transform && { transform }) });
      at = ms(at + pic.seconds);
    }
    if (!own.length) continue;
    clips.push(...own);
    const src = p.voice && sources[p.voice.file];
    if (p.voice && src?.sound) {
      // One piece through the whole part, going with its first picture.
      const key = videoInsertClipKey(own[0].id);
      sounds[key] = { audio: { file: src.sound.id, track: voiceTrack(group).id }, parts: [soundPart(key, start, p.voice.from, Math.min(src.sound.duration, p.voice.from + (at - start)))], locked: true };
      used.add('voice');
    } else if (!p.voice)
      own.forEach((c, n) => {
        const from = sources[p.pictures[n].file];
        if (!from?.sound) return;
        const key = videoInsertClipKey(c.id);
        sounds[key] = { audio: { file: from.sound.id, track: soundTrack(group).id }, parts: [soundPart(key, c.start, insertFrom(c), Math.min(from.sound.duration, insertFrom(c) + insertLength(c)), 0.15)], locked: true };
        used.add('place');
      });
    const part: StoryPart = { id: newId(), role: p.role, why: p.why, clips: own.map((c) => c.id), heard: p.voice?.text ?? '' };
    if (p.text?.ai) {
      if (!style.noAi) Object.assign(part, { offer: p.text.words, key: p.text.key });
    } else if (p.text) {
      const item = superText(newId(), p.text.words, p.text.key, onCut(textSpan(start, at, p.text.at), own.map((c) => c.start)), style, aspect, measure, look, (at - start) / own.length < 1.1);
      texts.push(item);
      Object.assign(part, { text: item.id, key: p.text.key });
    }
    parts.push(part);
  }
  clips = styleClips(clips, style);
  const looks = styleLooks(style, at, newId());
  return {
    fields: {
      videoTrim: { start: 0, end: at },
      leadIn: null,
      videoInserts: clips,
      videoTexts: texts.length ? texts : null,
      videoLooks: looks.length ? looks : null,
      videoFrame: shape === '9:16' ? { ratio: '9:16', x: 0.5, y: 0.5, keys: [] } : null,
      // The project's own video and its captions are another film's.
      videoTracks: { v1Off: true, captionsOff: true },
      videoMix: { ...mix, tracks: true, original: false, ...(dubbed && { sound: { ...mix?.sound, dub: { ...mix?.sound?.dub, gain: -60 } } }) },
      sounds,
      tracks: [...(used.has('voice') ? [voiceTrack(group)] : []), ...(used.has('place') ? [soundTrack(group)] : [])],
    },
    parts,
    base: { texts, clips: clips.map(({ id, length, dissolve, dip, wipe }) => ({ id, length, dissolve, dip, wipe })), looks },
    seconds: at,
  };
};

/** The project with the made story on a new timeline, open. `sounds`: the footage's sound files it plays, added once. */
export const addStory = (job: StoryJob, first: string, made: MadeStory, { id, name, sounds, ...told }: { id: string; name: string; sounds: AudioFileRecord[] } & Pick<StoryDraft, 'group' | 'version' | 'plan' | 'files' | 'shape' | 'mine' | 'look'>): Partial<BatchJob> => {
  const { current, list } = timelinesOf(job, first);
  const open = list.find((t) => t.id === current)?.story;
  // Another version is made while one is open: both go back to where the first was made from.
  const from = open && open.group === told.group ? open.from : current;
  const out = addTimeline(job, first, { id, name: list.some((t) => t.name === name) ? freeName(list, name) : name, fields: made.fields });
  const story: StoryDraft = { ...told, from, parts: made.parts, base: made.base, ...(made.auto && { auto: made.auto }) };
  const have = new Set((job.syncAudioFiles ?? []).map((f) => f.id));
  const fresh = sounds.filter((s) => !have.has(s.id));
  return {
    ...out,
    videoTimelines: { ...out.videoTimelines!, list: out.videoTimelines!.list.map((t) => (t.id === id ? { ...t, story } : t)) },
    ...(fresh.length > 0 && { syncAudioFiles: [...(job.syncAudioFiles ?? []), ...fresh] }),
  };
};

/** The open draft made again of the same plan (with My style, or without it), in the place of the one there. */
export const remakeStory = (job: StoryJob, first: string, made: MadeStory, id: string, mine: boolean): Partial<BatchJob> => {
  const now = openStory(job);
  if (!now) return {};
  const { group, version, plan, files, shape, look } = now.story;
  const without = { ...job, videoTimelines: { ...job.videoTimelines!, list: job.videoTimelines!.list.map((t) => (t.id === now.slot.id ? { ...t, name: '' } : t)) } };
  const out = addStory(without, first, made, { id, name: now.slot.name, group, version, plan, files, shape, mine, look, sounds: [] });
  return { ...out, videoTimelines: { ...out.videoTimelines!, list: out.videoTimelines!.list.filter((t) => t.id !== now.slot.id) } };
};

/* ---------- a place for each text ---------- */

/** Where the app put a text, while it is still there. */
export const autoOf = (story: Pick<StoryDraft, 'auto'>, item: Pick<TextItem, 'id' | 'x' | 'y'>): AutoPlace | null => {
  const a = story.auto?.[item.id];
  return a && Math.abs(a.x - item.x) < 0.003 && Math.abs(a.y - item.y) < 0.003 ? a : null;
};
/** The soft dark halo of a design, as strong as the picture there needs it. A text without one (a plate, the user's own finish) keeps its look. */
const haloFor = (shade: TextItem['shade'], need: number): TextItem['shade'] =>
  shade?.glow?.on && shade.glow.color === '#000000' ? { ...shade, glow: { ...shade.glow, size: ms(1.2 + need * 1.1), strength: ms(0.4 + need * 0.45) } } : shade;

/** What is asked for each text: from its size before it was ever brought down. */
export const placeTexts = (
  texts: TextItem[],
  frames: Map<string, FrameRead[]>,
  { auto, aspect, measure, own, before }: { auto?: StoryDraft['auto']; aspect: number; measure: MeasureText; /** Texts whose size is the user's. */ own?: ReadonlySet<string>; before?: { x: number; y: number } }
): { texts: TextItem[]; auto: Record<string, AutoPlace> } => {
  const asked = [...texts].sort((a, b) => a.start - b.start).map((t) => {
    const was = auto?.[t.id];
    const same = was && Math.abs(was.size - t.size) < 0.02;
    const side = t.shade?.align === 'left' || t.shade?.align === 'right' ? (same ? was.side : t.shade.align) : same ? was.side : 'center';
    return { item: t, full: same ? was.full : t.size, side, own: Boolean(own?.has(t.id) || (same && was.own)) };
  });
  const spots = choosePlaces(
    asked.map(({ item, full, side, own: fixed }) => ({ ...measure({ ...item, size: full }, aspect), side, smaller: !fixed, frames: frames.get(item.id) ?? [] })),
    aspect,
    before
  );
  const placed: Record<string, AutoPlace> = {};
  const next = new Map<string, TextItem>();
  asked.forEach(({ item, full, side, own: fixed }, i) => {
    const spot: TextSpot | null = spots[i];
    if (!spot) return;
    const size = Math.round(full * spot.size * 100) / 100;
    next.set(item.id, { ...item, x: spot.x, y: spot.y, size, shade: { ...haloFor(item.shade, spot.shade), align: spot.side } });
    placed[item.id] = { x: spot.x, y: spot.y, size, full, side, ...(fixed && { own: true }) };
  });
  return { texts: texts.map((t) => next.get(t.id) ?? t), auto: placed };
};

/** A film just made, its texts where there is room for them. */
export const withPlaces = (made: MadeStory, frames: Map<string, FrameRead[]>, aspect: number, measure: MeasureText, ownSize: boolean): MadeStory => {
  const texts = made.fields.videoTexts ?? [];
  const placed = placeTexts(texts, frames, { aspect, measure, own: ownSize ? new Set(texts.map((t) => t.id)) : undefined });
  return { ...made, fields: { ...made.fields, videoTexts: texts.length ? placed.texts : null }, base: { ...made.base, texts: placed.texts }, auto: placed.auto };
};

/**
 * Places found for texts of the open story, put on it. What the draft was made
 * as goes along (`base`), so a place the app chose is never taken for a habit
 * of the user's.
 */
export const applyPlaces = (job: StoryJob, placed: { texts: TextItem[]; auto: Record<string, AutoPlace> }): Partial<BatchJob> | null => {
  const now = openStory(job);
  if (!now) return null;
  const to = new Map(placed.texts.filter((t) => placed.auto[t.id]).map((t) => [t.id, t]));
  // Changed while its place was looked for: that place was for another text.
  for (const t of job.videoTexts ?? []) {
    const p = to.get(t.id);
    if (p && (t.text !== p.text || t.start !== p.start || t.end !== p.end)) to.delete(t.id);
  }
  if (!(job.videoTexts ?? []).some((t) => to.has(t.id))) return null;
  const put = (t: TextItem, size: number): TextItem => {
    const p = to.get(t.id)!;
    const glow = t.shade?.glow?.on && p.shade?.glow ? { glow: p.shade.glow } : {};
    return { ...t, x: p.x, y: p.y, size, shade: { ...t.shade, align: p.shade?.align, ...glow } };
  };
  const share = (id: string) => placed.auto[id].size / placed.auto[id].full;
  const before = (id: string) => (now.story.auto?.[id] ? now.story.auto[id].size / now.story.auto[id].full : 1);
  return {
    videoTexts: job.videoTexts!.map((t) => (to.has(t.id) ? put(t, placed.auto[t.id].size) : t)),
    ...withDraft(job, (s) => ({
      ...s,
      auto: { ...s.auto, ...Object.fromEntries(Object.entries(placed.auto).filter(([id]) => to.has(id))) },
      base: { ...s.base, texts: s.base.texts.map((t) => (to.has(t.id) ? put(t, Math.round((t.size / before(t.id)) * share(t.id) * 100) / 100) : t)) },
    })),
  };
};

/* ---------- the open story ---------- */

export const openStory = (job: Pick<BatchJob, 'videoTimelines'>): { slot: TimelineSlot; story: StoryDraft } | null => {
  const slot = job.videoTimelines?.list.find((t) => t.id === job.videoTimelines!.current);
  return slot?.story ? { slot, story: slot.story } : null;
};
/** The drafts made in one go with this one, itself among them, in order. */
export const versionsOf = (job: Pick<BatchJob, 'videoTimelines'>, story: StoryDraft): TimelineSlot[] =>
  (job.videoTimelines?.list ?? []).filter((t) => t.story?.group === story.group && !t.story.kept).sort((a, b) => a.story!.version - b.story!.version);
/** Drafts waiting on other timelines: the latest version of each group. */
export const waitingStories = (job: Pick<BatchJob, 'videoTimelines'>): TimelineSlot[] => {
  const last = new Map<string, TimelineSlot>();
  for (const t of job.videoTimelines?.list ?? []) if (t.story && !t.story.kept && t.id !== job.videoTimelines!.current && (last.get(t.story.group)?.story!.version ?? 0) <= t.story.version) last.set(t.story.group, t);
  return [...last.values()];
};

const withDraft = (job: StoryJob, change: (story: StoryDraft) => StoryDraft): Partial<BatchJob> => {
  const now = openStory(job);
  if (!now) return {};
  return { videoTimelines: { ...job.videoTimelines!, list: job.videoTimelines!.list.map((t) => (t.id === now.slot.id ? { ...t, story: change(now.story) } : t)) } };
};

/** A part as it is on the timeline now: its clips in time order, from where to where. Null when none of them is left. */
export const partNow = (part: StoryPart, clips: VideoInsert[]): { clips: VideoInsert[]; start: number; end: number } | null => {
  const mine = part.clips.flatMap((id) => clips.find((c) => c.id === id) ?? []).sort((a, b) => a.start - b.start);
  return mine.length ? { clips: mine, start: mine[0].start, end: Math.max(...mine.map((c) => videoInsertEnd(c, Infinity))) } : null;
};

/** Everything on this timeline from `at` on moved `by` seconds, and its end with it. */
const moveRest = (job: StoryJob, at: number, by: number): Partial<BatchJob> => {
  const held = (start: number) => start >= at - NEAR;
  const span = <T extends { start: number; end: number }>(x: T): T => (held(x.start) ? { ...x, start: ms(x.start + by), end: ms(x.end + by) } : x);
  const own = new Set((job.syncAudioTracks ?? []).filter((t) => t.id !== 'background').map((t) => t.id));
  return {
    videoInserts: (job.videoInserts ?? []).map((c) => (held(c.start) ? { ...c, start: ms(c.start + by) } : c)),
    videoTexts: job.videoTexts?.map(span) ?? null,
    // A look over the whole film goes on being over the whole of it.
    videoLooks: job.videoLooks?.map((l) => (held(l.start) ? span(l) : l.end >= at - NEAR ? { ...l, end: ms(l.end + by) } : l)) ?? null,
    syncEdits: job.syncEdits ? Object.fromEntries(Object.entries(job.syncEdits).map(([k, e]) => [k, e.audio && own.has(e.audio.track) && e.parts.some((p) => held(p.start)) ? { ...e, parts: e.parts.map((p) => (held(p.start) ? { ...p, start: ms(p.start + by) } : p)) } : e])) : null,
    ...(job.videoTrim && { videoTrim: { ...job.videoTrim, end: ms(Math.max(1, job.videoTrim.end + by)) } }),
  };
};

/** How much shorter and longer a part can be made: never into its words, never past its last picture's file. */
export const partRoom = (job: StoryJob, part: StoryPart): { less: number; more: number } => {
  const now = partNow(part, job.videoInserts ?? []);
  if (!now) return { less: 0, more: 0 };
  const last = now.clips[now.clips.length - 1];
  const voice = part.heard ? now.clips.flatMap((c) => job.syncEdits?.[videoInsertClipKey(c.id)]?.parts ?? []).filter((p) => !p.muted) : [];
  const said = voice.length ? Math.max(...voice.map((p) => p.start + (p.to - p.from) / p.rate)) : now.start;
  return { less: ms(Math.max(0, Math.min(insertLength(last) - 0.6, now.end - said))), more: ms(Math.max(0, last.freeze ? 60 : last.duration - insertFrom(last) - insertLength(last) * (last.speed ?? 1))) };
};

/** A part made longer or shorter at its end, everything after it going along. Null when it cannot be. */
export const resizePart = (job: StoryJob, partId: string, by: number): Partial<BatchJob> | null => {
  const part = openStory(job)?.story.parts.find((p) => p.id === partId);
  const now = part && partNow(part, job.videoInserts ?? []);
  if (!part || !now) return null;
  const room = partRoom(job, part);
  const d = by < 0 ? -Math.min(room.less, -by) : Math.min(room.more, by);
  if (Math.abs(d) < 0.05) return null;
  const moved = moveRest(job, now.end, d);
  const last = now.clips[now.clips.length - 1];
  const key = videoInsertClipKey(last.id);
  const sound = moved.syncEdits?.[key];
  return {
    ...moved,
    videoInserts: moved.videoInserts!.map((c) => (c.id === last.id ? { ...c, length: ms(insertLength(c) + d) } : c)),
    // Its text stays until the part ends.
    videoTexts: moved.videoTexts?.map((t) => (t.id === part.text && Math.abs(now.end - t.end) < 0.5 ? { ...t, end: ms(Math.max(t.start + 0.5, t.end + d)) } : t)) ?? null,
    // The sound of the place goes with its picture; a voice is as long as it is.
    ...(!part.heard && sound?.parts.length === 1 && { syncEdits: { ...moved.syncEdits, [key]: { ...sound, parts: [{ ...sound.parts[0], to: ms(Math.max(sound.parts[0].from + 0.1, sound.parts[0].to + d)) }] } } }),
  };
};

/** A part taken out and the gap closed. The last one stays. */
export const dropPart = (job: StoryJob, partId: string): Partial<BatchJob> | null => {
  const open = openStory(job);
  const part = open?.story.parts.find((p) => p.id === partId);
  const now = part && partNow(part, job.videoInserts ?? []);
  if (!open || !part || !now || open.story.parts.filter((p) => partNow(p, job.videoInserts ?? [])).length < 2) return null;
  const gone = new Set(now.clips.map((c) => c.id));
  const edits = Object.fromEntries(Object.entries(job.syncEdits ?? {}).filter(([k]) => ![...gone].some((id) => k === videoInsertClipKey(id))));
  const rest: StoryJob = { ...job, videoInserts: (job.videoInserts ?? []).filter((c) => !gone.has(c.id)), videoTexts: (job.videoTexts ?? []).filter((t) => t.id !== part.text), syncEdits: edits };
  return { ...moveRest(rest, now.end, now.start - now.end), ...withDraft(job, (s) => ({ ...s, parts: s.parts.filter((p) => p.id !== partId) })) };
};

/** Another picture in a clip's place: the same time and length, its voice as it was. Null when the stretch is too short. */
export const swapPicture = (job: StoryJob, clipId: string, src: Pick<StorySource, 'file' | 'duration' | 'width' | 'height'>, look: StoryLook, aspect: number): Partial<BatchJob> | null => {
  const clip = (job.videoInserts ?? []).find((c) => c.id === clipId);
  if (!clip) return null;
  const length = insertLength(clip);
  if (look.to - look.from < 0.5 || src.duration < length) return null;
  // From the middle of the stretch; one shorter than the clip runs on into what comes after it.
  const from = Math.min(Math.max(0, look.to - look.from > length ? (look.from + look.to - length) / 2 : look.from + 0.12), src.duration - length);
  const { transform: _t, keys: _k, crop: _c, speed: _s, freeze: _f, reversed: _r, rendered: _n, takes: _a, nest: _e, ramp: _p, ...kept } = clip;
  const transform = fillFrame(src.width, src.height, aspect, look);
  const next: VideoInsert = { ...kept, file: src.file, duration: src.duration, from: ms(from), length, ...(transform && { transform }) };
  const story = openStory(job)?.story;
  const quiet = story?.parts.some((p) => !p.heard && p.clips.includes(clipId));
  const key = videoInsertClipKey(clipId);
  const edits = { ...job.syncEdits };
  // The sound of the place it was: not this one's.
  if (quiet) delete edits[key];
  return { videoInserts: (job.videoInserts ?? []).map((c) => (c.id === clipId ? next : c)), ...(quiet && { syncEdits: Object.keys(edits).length ? edits : null }) };
};

/** The AI's own words taken onto the picture, or left out. */
export const settleOffer = (job: StoryJob, partId: string, use: boolean, make: (words: string, key: string, span: { start: number; end: number }) => TextItem): Partial<BatchJob> => {
  const part = openStory(job)?.story.parts.find((p) => p.id === partId);
  const now = part && partNow(part, job.videoInserts ?? []);
  if (!part?.offer) return {};
  const item = use && now ? make(part.offer, part.key ?? '', onCut(textSpan(now.start, now.end, 0.3), (job.videoInserts ?? []).map((c) => c.start))) : null;
  return {
    ...(item && { videoTexts: [...(job.videoTexts ?? []), item].sort((a, b) => a.start - b.start) }),
    // Taken as it was offered: only what is changed on it afterwards is the user's own hand.
    ...withDraft(job, (s) => ({ ...s, ...(item && { base: { ...s.base, texts: [...s.base.texts, item] } }), parts: s.parts.map((p) => (p.id === partId ? { ...p, offer: undefined, offered: use ? 'used' : 'out', ...(item && { text: item.id }) } : p)) })),
  };
};

/** The word that carries a part's text, picked by hand. */
export const setPartKey = (job: StoryJob, partId: string, key: string): Partial<BatchJob> => withDraft(job, (s) => ({ ...s, parts: s.parts.map((p) => (p.id === partId ? { ...p, key } : p)) }));

/** The open draft kept: one of the project's timelines from now on; its other versions go. */
export const keepStory = (job: StoryJob): Partial<BatchJob> => {
  const now = openStory(job);
  if (!now) return {};
  const list = job.videoTimelines!.list.filter((t) => t.id === now.slot.id || t.story?.group !== now.story.group || t.story.kept);
  return { videoTimelines: { ...job.videoTimelines!, list: list.map((t) => (t.id === now.slot.id ? { ...t, story: { ...now.story, kept: true } } : t)) } };
};

/** The open draft and its versions thrown away: back on the timeline it was made from. */
export const discardStory = (job: StoryJob, first: string): Partial<BatchJob> => {
  const now = openStory(job);
  if (!now) return {};
  const others = job.videoTimelines!.list.filter((t) => t.held && (t.story?.group !== now.story.group || t.story.kept));
  const to = others.find((t) => t.id === now.story.from) ?? others[0];
  if (!to) return {};
  const back = switchTimeline(job, first, to.id);
  return { ...back, videoTimelines: { ...back.videoTimelines!, list: back.videoTimelines!.list.filter((t) => t.id === to.id || t.story?.group !== now.story.group || t.story.kept) } };
};

/** What the user changed in the open draft. */
export const learnFromStory = (job: StoryJob, aspect: number, measure: MeasureText): Learned => {
  const now = openStory(job);
  if (!now) return { habits: [], once: [] };
  const { base, parts } = now.story;
  const boxed = (item: TextItem) => {
    const { w, h } = measure(item, aspect);
    return { item, box: { x: item.x - w / 2, y: item.y - h / 2, w, h } };
  };
  const clips = [...(job.videoInserts ?? [])].sort((a, b) => a.start - b.start);
  const film = (texts: TextItem[], own: FilmState['clips'], looks: VideoLook[]): FilmState => ({ texts: texts.map(boxed), clips: own, looks, seconds: job.videoTrim?.end ?? 0 });
  return learnFrom(
    film(base.texts, base.clips, base.looks),
    film(job.videoTexts ?? [], clips.map((c) => ({ ...c, length: ms(insertLength(c)) })), job.videoLooks ?? []),
    aspect,
    { offered: parts.filter((p) => p.offered).length, used: parts.filter((p) => p.offered === 'used').length }
  );
};

/** The first words or picture of a film, for the next version to be another one. */
export const hookOf = (parts: StoryPart[]) => {
  const p = parts[0];
  return p ? `${p.role}: ${p.heard || p.why}` : '';
};

/** The stretch of the footage a clip shows. */
export const lookOf = (clip: VideoInsert, seen: SeenFile[]): { file: SeenFile; look: StoryLook } | null => {
  const file = seen.find((f) => f.key === mediaKey(clip.file));
  const at = insertFrom(clip) + insertLength(clip) / 2;
  const look = file?.looks.find((l) => at >= l.from && at < l.to) ?? file?.looks[0];
  return file && look ? { file, look } : null;
};

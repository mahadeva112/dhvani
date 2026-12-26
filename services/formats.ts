import type { BatchJob } from '../types';
import { placeNewClip } from './agentClips.ts';
import { BACKGROUND_TRACK } from './backgroundStems.ts';
import { DEFAULT_CAPTION_STYLE, normalizeCaptionStyle, type CaptionStyle } from './captionStyle.ts';
import { applyTextPreset, presetOfText, type TextPresetLook } from './textPresets.ts';
import { newTextItem, normalizeTextItems, type TextItem } from './textOverlay.ts';
import { clampTrim, cleanKeys, insertTrack, mainKeys, stillClip, topVideoTrack, videoInsertEnd, type ClipTransform, type Keyframe, type VideoInsert } from './videoEdit.ts';
import { FONT_LANGUAGES, cleanLanguageFonts, fontFor, languageFontsText, languageOfWords, saidFonts, type LanguageFonts } from './languageFonts.ts';
import { textScript } from './fontScript.ts';
import { LOOKS, normalizeLooks, versionOf, type LookId, type LookVersion, type VideoLook } from './videoLooks.ts';

/*
 * Formats (Tools and settings › Formats): how a whole video is edited, kept
 * under one name and put on another video by that name, here or by an AI app
 * (2026-12-26, docs/formats-mock.html). Made by saying it, or read from an
 * edited project. A part a format does not have is left as each video has it.
 *
 * Put on, it is one step of Undo, and can be taken off again until it is
 * kept: only what it put there goes, and only while it is as it was put. The
 * words and the dub are never touched, and nothing of the user's own (a colour,
 * a zoom on V1) is written over.
 */

/** The limits its captions are cut by (srtService): the app keeps these for every project. */
export interface FormatCues {
  words?: number;
  lines?: number;
  chars?: number;
  seconds?: number;
}
export interface FormatTitle {
  look: TextPresetLook;
  x: number;
  y: number;
  seconds: number;
}
export interface FormatLogo {
  name: string;
  /** The picture itself, as a data URL; '' until one is given. */
  data: string;
  /** How long it stays at the end; with `all`, it is on the whole video. */
  seconds: number;
  all: boolean;
  transform?: Partial<ClipTransform>;
  opacity?: number;
  fadeIn?: number;
  fadeOut?: number;
}
export interface FormatParts {
  /** Only what the format says; the rest stays as the video's captions have it. */
  captions?: Partial<CaptionStyle>;
  cues?: FormatCues;
  title?: FormatTitle;
  /** The font of each dub language, for the title and the captions: it comes before the fonts in `captions` and `title`. */
  fonts?: LanguageFonts;
  logo?: FormatLogo;
  /** V1 goes a little nearer and back, about this often, where a line starts. */
  pace?: { seconds: number; zoom: number };
  look?: LookVersion;
  music?: { gainDb: number };
}
export interface EditFormat {
  id: string;
  name: string;
  from: 'said' | 'project' | 'ai';
  /** The project it was read from. */
  source: string;
  at: number;
  parts: FormatParts;
  /** Anything else, in words: AI apps follow it, the app itself does not. */
  rules: string;
}
/** What a project keeps of the format on it: what was put, and what was there before. */
export interface PutFormat {
  id: string;
  name: string;
  kept?: boolean;
  textId?: string;
  clipId?: string;
  lookId?: string;
  captions?: { put: Partial<CaptionStyle>; was: Partial<CaptionStyle> | null };
  zoom?: Keyframe[];
  music?: { track: string; put: number; was: number };
  cues?: { put: FormatCues; was: FormatCues };
}

const finite = (v: unknown, lo: number, hi: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const ms = (s: number) => Math.round(s * 1000) / 1000;
/** Without the parts that hold nothing. */
const held = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/* ---------- what a format is made of, row by row ---------- */

export type RowId = 'place' | 'color' | 'key' | 'letters' | 'behind' | 'motion' | 'cues' | 'title' | 'fonts' | 'logo' | 'pace' | 'look' | 'music';
const CAPTION_ROWS: Partial<Record<RowId, readonly (keyof CaptionStyle)[]>> = {
  place: ['place', 'margin', 'offsetX'],
  color: ['color'],
  key: ['autoWord', 'highlight', 'highlightColor', 'highlightPop'],
  letters: ['font', 'size', 'weight', 'bold'],
  behind: ['background', 'box', 'boxColor', 'boxOpacity', 'outline', 'outlineColor', 'shadow', 'shade'],
  motion: ['animIn', 'animOut', 'animSeconds', 'motion', 'motionBuild', 'motionSpeed', 'motionOut', 'motionOutMs', 'motionStepMs', 'motionOrder', 'motionEaseIn', 'motionEaseOut', 'smart', 'pattern', 'stack', 'stackScale', 'chunk', 'chunkBy'],
};
export const FORMAT_ROWS: { id: RowId; label: string }[] = [
  { id: 'place', label: 'Captions' },
  { id: 'color', label: 'Colour' },
  { id: 'key', label: 'Key word' },
  { id: 'letters', label: 'Letters' },
  { id: 'behind', label: 'Behind them' },
  { id: 'motion', label: 'Movement' },
  { id: 'cues', label: 'Words a line' },
  { id: 'title', label: 'Title' },
  { id: 'fonts', label: 'Font by language' },
  { id: 'logo', label: 'Logo' },
  { id: 'pace', label: 'Zoom cut' },
  { id: 'look', label: 'Picture colour' },
  { id: 'music', label: 'Music level' },
];

export const hasRow = (parts: FormatParts, id: RowId): boolean => {
  const keys = CAPTION_ROWS[id];
  return keys ? keys.some((k) => parts.captions?.[k] !== undefined) : parts[id as Exclude<keyof FormatParts, 'captions'>] !== undefined;
};
/** The format without these rows: each video keeps its own there. */
export const withoutRows = (parts: FormatParts, off: ReadonlySet<RowId>): FormatParts => {
  const next: FormatParts = { ...parts };
  const captions = { ...parts.captions };
  for (const id of off) {
    const keys = CAPTION_ROWS[id];
    if (keys) for (const k of keys) delete captions[k];
    else delete next[id as Exclude<keyof FormatParts, 'captions'>];
  }
  if (Object.keys(captions).length) next.captions = captions;
  else delete next.captions;
  return next;
};

const COLOR_NAMES: [string, string][] = [
  ['#ffffff', 'White'], ['#fde047', 'Yellow'], ['#fcd34d', 'Amber'], ['#fb923c', 'Orange'], ['#ef4444', 'Red'], ['#4ade80', 'Green'], ['#38bdf8', 'Blue'], ['#111111', 'Black'],
];
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** What a colour is called: the nearest plain one, or its number when none is near. */
export const colorName = (hex: string): string => {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const far = ([other]: [string, string]) => rgb(hex).reduce((n, v, i) => n + (v - rgb(other)[i]) ** 2, 0);
  const best = [...COLOR_NAMES].sort((a, b) => far(a) - far(b))[0];
  return far(best) < 3600 ? best[1] : hex;
};
const dB = (n: number) => `${n > 0 ? '+' : ''}${Math.round(n * 10) / 10} dB`;
const secs = (n: number) => `${Math.round(n * 10) / 10} s`;
export const KEY_WORDS = { off: 'None', last: 'The last word', longest: 'The longest word', numbers: 'Numbers' } as const;

/** One row in words; '' when the format does not have it. */
export const rowText = (parts: FormatParts, id: RowId): string => {
  const c = parts.captions ?? {};
  if (!hasRow(parts, id)) return '';
  switch (id) {
    case 'place':
      return c.place === 'top' ? 'Top' : c.place === 'middle' ? 'Middle' : 'Bottom';
    case 'color':
      return colorName(c.color!);
    case 'key': {
      const rule = c.autoWord && c.autoWord !== 'off' ? KEY_WORDS[c.autoWord] : c.highlight ? 'The word being said' : '';
      return rule ? `${rule}${c.highlightColor ? `, ${colorName(c.highlightColor).toLowerCase()}` : ''}` : 'None';
    }
    case 'letters':
      return [!parts.fonts && c.font, c.weight && { regular: 'regular', bold: 'bold', black: 'extra bold' }[c.weight], c.size && `${Math.round(c.size * 10) / 10}% tall`].filter(Boolean).join(', ');
    case 'behind':
      return [c.background && { none: 'No box', box: 'A box', strip: 'A strip' }[c.background], c.outline ? 'outline' : '', c.shadow && c.shadow !== 'none' ? `${c.shadow} shadow` : ''].filter(Boolean).join(', ') || 'None';
    case 'motion':
      return c.smart?.on ? 'Smart Auto' : c.motion ? 'Its own animation' : c.pattern?.ids.length ? 'Several in turns' : { none: 'None', fade: 'Fade', pop: 'Pop', slide: 'Slide', words: 'Word by word' }[c.animIn ?? 'none'];
    case 'cues':
      return [parts.cues!.words && `${parts.cues!.words} words`, parts.cues!.lines && `${parts.cues!.lines} ${parts.cues!.lines === 1 ? 'line' : 'lines'}`].filter(Boolean).join(', ');
    case 'title':
      return `At the start, ${secs(parts.title!.seconds)}`;
    case 'fonts':
      return languageFontsText(parts.fonts!);
    case 'logo':
      return `${parts.logo!.all ? 'On the whole video' : `At the end, ${secs(parts.logo!.seconds)}`}${parts.logo!.data ? '' : ', no picture yet'}`;
    case 'pace':
      return `About every ${secs(parts.pace!.seconds)}`;
    case 'look':
      return LOOKS.find((l) => l.id === parts.look!.look)?.label ?? 'Its own colour';
    case 'music':
      return dB(parts.music!.gainDb);
  }
};
/** A format in one line, for a list. */
export const formatSummary = (f: EditFormat): string => {
  const c = f.parts.captions;
  const captions = [c?.color && colorName(c.color).toLowerCase(), c?.place, f.parts.cues?.words && `${f.parts.cues.words} words a line`].filter(Boolean).join(', ');
  return [
    captions && `Captions: ${captions}`,
    f.parts.title && 'title',
    f.parts.logo && 'logo',
    f.parts.pace && `zoom cut every ${secs(f.parts.pace.seconds)}`,
    f.parts.look && rowText(f.parts, 'look').toLowerCase(),
    f.parts.music && `music ${dB(f.parts.music.gainDb)}`,
  ].filter(Boolean).join(' · ') || 'Only rules in words';
};

/* ---------- made safe ---------- */

const cleanCaptions = (raw: unknown): Partial<CaptionStyle> | undefined => {
  const given = obj(raw) as Partial<CaptionStyle>;
  const whole = normalizeCaptionStyle({ ...DEFAULT_CAPTION_STYLE, ...given }) as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const keys of Object.values(CAPTION_ROWS)) for (const k of keys!) if (given[k] !== undefined && whole[k] !== undefined) out[k] = whole[k];
  // Kept in pairs, one alone would be read as the other's old value.
  if ('weight' in out) out.bold = out.weight !== 'regular';
  if ('background' in out) out.box = out.background === 'box';
  return Object.keys(out).length ? (out as Partial<CaptionStyle>) : undefined;
};
const cleanLook = (raw: unknown): LookVersion | undefined => {
  const one = raw && typeof raw === 'object' ? normalizeLooks([{ ...(raw as object), id: 'f', start: 0, end: 1, window: undefined, versions: undefined }])[0] : undefined;
  return one && versionOf(one);
};
const cleanTitle = (raw: unknown): FormatTitle | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = obj(raw);
  const look = presetOfText(applyTextPreset(newTextItem(0, 10, 'f'), obj(r.look) as TextPresetLook));
  return { look, x: finite(r.x, 0, 1) ?? 0.5, y: finite(r.y, 0, 1) ?? 0.2, seconds: finite(r.seconds, 0.5, 30) ?? 3 };
};
const cleanTransform = (raw: unknown): Partial<ClipTransform> | undefined => {
  const r = obj(raw);
  const out = held({ zoom: finite(r.zoom, 0.05, 8), x: finite(r.x, -2, 2), y: finite(r.y, -2, 2), rotation: finite(r.rotation, -360, 360) });
  return Object.keys(out).length ? out : undefined;
};
const cleanLogo = (raw: unknown): FormatLogo | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = obj(raw);
  return held({
    name: str(r.name, 120) || 'Logo',
    data: typeof r.data === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(r.data) ? r.data : '',
    seconds: finite(r.seconds, 0.5, 30) ?? 2,
    all: r.all === true,
    transform: cleanTransform(r.transform),
    opacity: finite(r.opacity, 0, 1),
    fadeIn: finite(r.fadeIn, 0, 5),
    fadeOut: finite(r.fadeOut, 0, 5),
  });
};
export const cleanParts = (raw: unknown): FormatParts => {
  const r = obj(raw);
  const [c, p, m] = [obj(r.cues), obj(r.pace), obj(r.music)];
  const whole = (v: unknown, lo: number, hi: number) => {
    const n = finite(v, lo, hi);
    return n === undefined ? undefined : Math.round(n);
  };
  const cues = held({ words: whole(c.words, 1, 15), lines: whole(c.lines, 1, 3), chars: whole(c.chars, 10, 60), seconds: finite(c.seconds, 1, 10) });
  const [pace, gainDb] = [finite(p.seconds, 1, 30), finite(m.gainDb, -48, 12)];
  return held({
    captions: cleanCaptions(r.captions),
    cues: cues.words || cues.lines ? cues : undefined,
    title: cleanTitle(r.title),
    fonts: cleanLanguageFonts(r.fonts),
    logo: cleanLogo(r.logo),
    pace: pace ? { seconds: pace, zoom: finite(p.zoom, 1.03, 2) ?? 1.15 } : undefined,
    look: cleanLook(r.look),
    music: gainDb === undefined ? undefined : { gainDb },
  });
};
/** A format as it can be shown and used; null when it holds nothing. */
export const cleanFormat = (raw: unknown): EditFormat | null => {
  const r = obj(raw);
  const [id, name, rules] = [str(r.id, 80), str(r.name, 60), str(r.rules, 2000)];
  const parts = cleanParts(r.parts);
  if (!id || !name || (!rules && !Object.keys(parts).length)) return null;
  return { id, name, from: r.from === 'project' || r.from === 'ai' ? r.from : 'said', source: str(r.source, 200), at: Number(r.at) || 0, parts, rules };
};
/** The format a name (or an id) means: as written, else the only one that begins so. */
export const findFormat = (formats: EditFormat[], asked: string): EditFormat | null => {
  const plain = (s: string) => s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
  const want = plain(asked);
  if (!want) return null;
  const exact = formats.find((f) => f.id === asked || plain(f.name) === want);
  const near = formats.filter((f) => plain(f.name).startsWith(want));
  return exact ?? (near.length === 1 ? near[0] : null);
};

/* ---------- said in words ---------- */

/** A format as it is said, by the user's AI model or by an AI app: plain values, each left out when nothing was said of it. */
export interface FormatSpec {
  captions?: {
    place?: 'bottom' | 'middle' | 'top';
    color?: string;
    keyWord?: 'off' | 'longest' | 'last' | 'numbers' | 'said';
    keyColor?: string;
    weight?: 'regular' | 'bold' | 'black';
    size?: number;
    font?: string;
    behind?: 'none' | 'box' | 'strip';
    comesIn?: 'none' | 'fade' | 'pop' | 'slide' | 'words';
    words?: number;
    lines?: number;
  };
  title?: { seconds?: number; color?: string; size?: number; place?: 'top' | 'middle' | 'bottom' };
  /** By language, for the title and captions alike or each its own. */
  fonts?: Record<string, string | { title?: string | null; captions?: string | null } | null>;
  logo?: { seconds?: number; where?: 'end' | 'all'; size?: LogoSize };
  zoomCutEvery?: number;
  look?: string;
  lookStrength?: number;
  musicDb?: number;
}
/** How big a logo is: its zoom, where 1 fills the picture as far as its shape lets it. */
export const LOGO_SIZES = { small: 0.2, medium: 0.4, large: 0.65, full: 1 } as const;
export type LogoSize = keyof typeof LOGO_SIZES;
const TITLE_Y = { top: 0.2, middle: 0.5, bottom: 0.8 };
const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
/**
 * What was said, as the parts of a format, over `on` (the format being
 * changed). A part said to be null is taken out.
 */
export const partsOfSpec = (raw: unknown, on: FormatParts = {}): FormatParts => {
  const s = obj(raw);
  const next: Record<string, unknown> = { ...on };
  if ('captions' in s) {
    if (s.captions === null) {
      delete next.captions;
      delete next.cues;
    } else {
      const c = obj(s.captions);
      const captions: Record<string, unknown> = { ...on.captions };
      const put = (key: string, v: unknown) => v !== undefined && v !== null && (captions[key] = v);
      put('place', c.place);
      put('color', isHex(c.color) ? c.color : undefined);
      if (c.keyWord === 'said') Object.assign(captions, { highlight: true, autoWord: 'off' });
      else if (typeof c.keyWord === 'string' && c.keyWord in KEY_WORDS) Object.assign(captions, { highlight: false, autoWord: c.keyWord });
      put('highlightColor', isHex(c.keyColor) ? c.keyColor : undefined);
      put('weight', c.weight);
      put('size', c.size);
      put('font', c.font);
      if (c.behind === 'none') Object.assign(captions, { background: 'none', ...(captions.outline === undefined && { outline: 4, outlineColor: '#000000', shadow: 'soft' }) });
      else put('background', c.behind);
      if (typeof c.comesIn === 'string') Object.assign(captions, { animIn: c.comesIn, motion: '' });
      next.captions = captions;
      if (c.words !== undefined || c.lines !== undefined) next.cues = held({ ...on.cues, words: (c.words as number) ?? on.cues?.words, lines: (c.lines as number) ?? on.cues?.lines, chars: undefined, seconds: undefined });
    }
  }
  if (s.title === null) delete next.title;
  else if (s.title) {
    const t = obj(s.title);
    const was = on.title;
    const look = { ...(was?.look ?? { size: 9, bold: true, effect: 'plain', animIn: 'fade', animOut: 'fade' }), ...(isHex(t.color) && { color: t.color }), ...(finite(t.size, 2, 30) && { size: t.size }) };
    next.title = { look, x: was?.x ?? 0.5, y: TITLE_Y[t.place as keyof typeof TITLE_Y] ?? was?.y ?? 0.2, seconds: t.seconds ?? was?.seconds ?? 3 };
  }
  if (s.fonts === null) delete next.fonts;
  else if (s.fonts !== undefined) next.fonts = saidFonts(s.fonts, on.fonts);
  // A caption font named for no language is meant for all of them.
  const everywhere = s.captions && on.fonts && s.fonts === undefined ? obj(s.captions).font : undefined;
  if (typeof everywhere === 'string') next.fonts = saidFonts(Object.fromEntries(Object.keys(FONT_LANGUAGES).map((l) => [l, { captions: everywhere }])), on.fonts);
  if (s.logo === null) delete next.logo;
  else if (s.logo) {
    const l = obj(s.logo);
    next.logo = { name: 'Logo', data: '', ...on.logo, seconds: l.seconds ?? on.logo?.seconds ?? 2, all: l.where ? l.where === 'all' : (on.logo?.all ?? false), ...(typeof l.size === 'string' && l.size in LOGO_SIZES && { transform: { ...on.logo?.transform, zoom: LOGO_SIZES[l.size as LogoSize] } }) };
  }
  if (s.zoomCutEvery === null) delete next.pace;
  else if (s.zoomCutEvery !== undefined) next.pace = { zoom: 1.15, ...on.pace, seconds: s.zoomCutEvery };
  if (s.look === null) delete next.look;
  else if (s.look !== undefined || (s.lookStrength !== undefined && on.look)) next.look = { ...(s.look === undefined ? on.look : { look: s.look, strength: 1 }), ...(finite(s.lookStrength, 0, 1) !== undefined && { strength: s.lookStrength }) };
  if (s.musicDb === null) delete next.music;
  else if (s.musicDb !== undefined) next.music = { gainDb: s.musicDb };
  return cleanParts(next);
};

/** A new format's words are set in the best font of each language, unless it names a font of its own. */
export const withLanguageFonts = (parts: FormatParts): FormatParts =>
  parts.fonts || parts.captions?.font || !(parts.captions || parts.title) ? parts : { ...parts, fonts: { title: {}, captions: {} } };

/** The looks a format can be told in one word (a colour set by hand comes only from a project). */
export const SAID_LOOKS: { id: LookId; label: string }[] = LOOKS.filter((l) => l.id !== 'grade').map(({ id, label }) => ({ id, label }));

/* ---------- read from an edited project ---------- */

type FormatJob = Pick<BatchJob, 'captionStyle' | 'videoTexts' | 'videoInserts' | 'videoTracks' | 'videoTrim' | 'videoLooks' | 'videoTransform' | 'syncEdits' | 'syncAudioTracks' | 'syncAudioFiles' | 'videoFormat'>;

/** The stretch the MP4 has. */
const span = (job: Pick<FormatJob, 'videoTrim'>, length: number) => (job.videoTrim ? clampTrim(job.videoTrim, length) : { start: 0, end: length });
/** The track the music is on: the background, else one that sounds over half of the video. */
export const musicTrack = (job: Pick<FormatJob, 'syncEdits' | 'syncAudioTracks'>, length: number) => {
  const tracks = job.syncAudioTracks ?? [];
  const sounds = new Map<string, number>();
  for (const edit of Object.values(job.syncEdits ?? {})) {
    if (edit?.audio?.track) sounds.set(edit.audio.track, (sounds.get(edit.audio.track) ?? 0) + edit.parts.reduce((n, p) => n + (p.muted ? 0 : Math.max(0, p.to - p.from)), 0));
  }
  return tracks.find((t) => t.id === BACKGROUND_TRACK && sounds.has(t.id)) ?? tracks.find((t) => (sounds.get(t.id) ?? 0) > length / 2) ?? null;
};
const middle = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
/** How often V1 goes nearer or back: its zoom keyframes that jump. */
const zoomPace = (job: FormatJob) => {
  const jumps = (mainKeys(job.videoTransform)?.zoom ?? []).filter((k, i, all) => k.e === 'hold' || all[i - 1]?.e === 'hold');
  if (jumps.length < 3) return undefined;
  const zoom = Math.max(...jumps.map((k) => k.v)) / Math.max(0.05, Math.min(...jumps.map((k) => k.v)));
  return zoom > 1.02 ? { seconds: ms(middle(jumps.slice(1).map((k, i) => k.t - jumps[i].t))), zoom: ms(zoom) } : undefined;
};
const plainText = (t: TextItem) => !t.comp && !t.lottie && !t.icon && !t.sub2 && !t.kinetic && Boolean(t.text.trim());

/**
 * A project's format, from its own numbers, and the logo's file for the
 * caller to put in it. What the project does not have is left out.
 */
export const readFormat = (job: FormatJob, { length, cues }: { length: number; cues: FormatCues }): { parts: FormatParts; logoFile: File | null } => {
  const { start, end } = span(job, length);
  const long = Math.max(0.1, end - start);
  const title = normalizeTextItems(job.videoTexts ?? [])
    .filter((t) => plainText(t) && t.start < start + Math.min(5, long * 0.2) && t.end - t.start < Math.max(10, long / 2))
    .sort((a, b) => b.size - a.size)[0];
  const shown = (job.videoInserts ?? []).filter((c) => c.still === 'image' && !c.off && c.start < end);
  const lasts = (c: VideoInsert) => videoInsertEnd(c, end) - Math.max(start, c.start);
  const logo = shown.find((c) => lasts(c) > long * 0.8) ?? shown.filter((c) => videoInsertEnd(c, end) > end - 0.6 && lasts(c) < Math.max(8, long * 0.2)).sort((a, b) => insertTrack(b) - insertTrack(a))[0];
  const look = normalizeLooks(job.videoLooks).find((l) => !l.window && l.strength > 0 && Math.min(end, l.end) - Math.max(start, l.start) > long * 0.6);
  const music = musicTrack(job, long);
  return {
    parts: cleanParts({
      captions: normalizeCaptionStyle(job.captionStyle ?? DEFAULT_CAPTION_STYLE),
      cues,
      ...(title && { title: { look: presetOfText(title), x: title.x, y: title.y, seconds: ms(title.end - Math.max(start, title.start)) } }),
      ...(logo && { logo: { name: logo.file.name, data: '', seconds: ms(lasts(logo)), all: lasts(logo) > long * 0.8, transform: logo.transform, opacity: logo.opacity, fadeIn: logo.fadeIn, fadeOut: logo.fadeOut } }),
      pace: zoomPace(job),
      ...(look && { look: versionOf(look) }),
      ...(music && { music: { gainDb: music.gainDb } }),
    }),
    logoFile: logo?.file ?? null,
  };
};

/* ---------- put on a video ---------- */

/** Where V1 changes its size: the start of a line, about every `every` seconds, never in the middle of what is said. */
export const zoomTimes = (starts: number[], every: number, from: number, to: number): number[] => {
  const at = [...new Set(starts.map(ms))].filter((t) => t > from + 0.5 && t < to - 0.5).sort((a, b) => a - b);
  const out: number[] = [];
  for (let last = from; out.length < 199; ) {
    const later = at.filter((t) => t >= last + every * 0.6);
    if (!later.length) break;
    last = later.reduce((best, t) => (Math.abs(t - last - every) < Math.abs(best - last - every) ? t : best));
    out.push(last);
  }
  return out;
};

export interface PutContext {
  /** The whole timeline, seconds. */
  length: number;
  /** When each line starts to be said. */
  starts: number[];
  /** Whether the video has captions to show. An Edit only video has none: their look is set all the same, and said to be waiting. */
  captioned?: boolean;
  /** The caption limits the app has now. */
  cues: FormatCues;
  /** The title's words; without them no title is put on. */
  title?: string;
  sub?: string;
  /** The dub language, as FONT_LANGUAGES names it; null for one that is not there. */
  language?: string | null;
  /** Whether this computer has a font that draws the language. */
  draws?: (font: string, language: string) => boolean;
  /** The logo as a file, made from its data. */
  logo?: File | null;
  newId: () => string;
}
export interface PutResult {
  updates: Partial<FormatJob>;
  /** The dub has to be made again (its tracks' levels). */
  render: boolean;
  done: string[];
  /** What it could not do alone, or left as the user has it. */
  needs: { row: RowId; text: string }[];
}

/** The project with the format on it gone again: only what was put there, and only where nobody changed it since. */
export const takeOffFormat = (job: FormatJob): { updates: Partial<FormatJob>; render: boolean; cues: FormatCues | null } => {
  const on = job.videoFormat;
  if (!on || on.kept) return { updates: {}, render: false, cues: null };
  const updates: Partial<FormatJob> = { videoFormat: null };
  if (on.textId) updates.videoTexts = (job.videoTexts ?? []).filter((t) => t.id !== on.textId);
  if (on.clipId) updates.videoInserts = (job.videoInserts ?? []).filter((c) => c.id !== on.clipId);
  if (on.lookId) updates.videoLooks = (job.videoLooks ?? []).filter((l) => l.id !== on.lookId);
  if (on.captions && same(job.captionStyle, on.captions.put)) updates.captionStyle = on.captions.was;
  if (on.zoom) {
    const { zoom, ...rest } = cleanKeys(job.videoTransform?.keys) ?? {};
    if (same(zoom, on.zoom)) updates.videoTransform = { ...job.videoTransform, keys: Object.keys(rest).length ? rest : null };
  }
  const track = on.music && job.syncAudioTracks?.find((t) => t.id === on.music!.track);
  if (track && track.gainDb === on.music!.put) {
    updates.syncAudioTracks = job.syncAudioTracks!.map((t) => (t === track ? { ...t, gainDb: on.music!.was } : t));
    updates.syncEdits = job.syncEdits;
  }
  return { updates, render: Boolean(updates.syncAudioTracks), cues: on.cues?.was ?? null };
};

/** The format on a project, in the place of one put on before and not kept. */
export const putFormat = (was: FormatJob, format: EditFormat, ctx: PutContext): PutResult => {
  const off = takeOffFormat(was);
  const job = { ...was, ...off.updates } as FormatJob;
  const { parts } = format;
  const updates: Partial<FormatJob> = { ...off.updates };
  const on: PutFormat = { id: format.id, name: format.name };
  const done: string[] = [];
  const needs: PutResult['needs'] = [];
  const { start, end } = span(job, ctx.length);
  const said = (id: RowId) => `${FORMAT_ROWS.find((r) => r.id === id)!.label}: ${rowText(parts, id)}`;

  // Each language in its own font, else the one the format names.
  const setIn: string[] = [];
  const fontOf = (use: 'title' | 'captions', language: string | null | undefined) => {
    if (!parts.fonts || !language || !ctx.draws) return {};
    const { font, missing } = fontFor(parts.fonts, use, language, ctx.draws);
    if (missing) needs.push({ row: 'fonts', text: `${missing} is not on this computer or has no ${language} letters: ${font} is used` });
    setIn.push(`${language} ${use} in ${font}`);
    return { font };
  };

  if (parts.captions || (parts.fonts && ctx.language && ctx.draws)) {
    const put = normalizeCaptionStyle({ ...(job.captionStyle ?? DEFAULT_CAPTION_STYLE), ...parts.captions, ...fontOf('captions', ctx.language) });
    updates.captionStyle = put;
    on.captions = { put, was: job.captionStyle ?? null };
    for (const { id } of FORMAT_ROWS) if (CAPTION_ROWS[id] && hasRow(parts, id)) done.push(said(id));
    if (parts.captions && ctx.captioned === false) needs.push({ row: 'place', text: 'Captions: this video has none to show; their look waits for a dub' });
  }
  // The limits as they were before this format, or the one it takes the place of.
  const cuesNow = off.cues ?? ctx.cues;
  if (parts.cues) {
    const { words = cuesNow.words, lines = cuesNow.lines, seconds = cuesNow.seconds } = parts.cues;
    // Room for that many words: said in words, a format names no letters.
    const chars = parts.cues.chars ?? Math.max(cuesNow.chars ?? 0, Math.min(50, (words ?? 5) * 8));
    on.cues = { put: { words, lines, seconds, chars }, was: cuesNow };
    done.push(said('cues'));
  }
  if (parts.title) {
    const words = ctx.title?.trim();
    if (words) {
      const from = ms(start);
      const base: TextItem = { ...newTextItem(from, ctx.length, ctx.newId()), text: words, sub: ctx.sub?.trim() ?? '', x: parts.title.x, y: parts.title.y, start: from, end: ms(Math.min(end, from + parts.title.seconds)) };
      const text = { ...applyTextPreset(base, parts.title.look), ...fontOf('title', languageOfWords(textScript(words)?.name ?? null, ctx.language ?? null)) };
      updates.videoTexts = [...(job.videoTexts ?? []), text].sort((a, b) => a.start - b.start);
      on.textId = text.id;
      done.push(said('title'));
    } else needs.push({ row: 'title', text: 'The title’s words' });
  }
  if (setIn.length) done.push(`Fonts: ${setIn.join(', ')}`);
  if (parts.logo) {
    const { all, seconds, transform, opacity, fadeIn, fadeOut } = parts.logo;
    if (ctx.logo) {
      const from = all ? start : Math.max(start, end - seconds);
      const clips = job.videoInserts ?? [];
      const fresh = stillClip(ctx.newId(), ctx.logo, from, clips.length ? topVideoTrack(clips, job.videoTracks) : 2, 'image', ms(end - from), held({ transform, opacity, fadeIn, fadeOut }));
      const clip = placeNewClip(clips, fresh, end, job.videoTracks);
      updates.videoInserts = [...clips, clip];
      on.clipId = clip.id;
      done.push(said('logo'));
    } else needs.push({ row: 'logo', text: 'The logo’s picture: add it to the format' });
  }
  if (parts.pace) {
    const { zoom: own, ...keys } = cleanKeys(job.videoTransform?.keys) ?? {};
    if (own?.length) needs.push({ row: 'pace', text: 'V1 has a zoom of its own here: left as it is' });
    else {
      const base = finite(job.videoTransform?.zoom, 0.05, 8) ?? 1;
      const times = zoomTimes(ctx.starts, parts.pace.seconds, start, end);
      if (times.length) {
        const near = Math.min(8, base * parts.pace.zoom);
        const zoom: Keyframe[] = [{ t: ms(start), v: base, e: 'hold' }, ...times.map((t, i): Keyframe => ({ t, v: i % 2 ? base : near, e: 'hold' }))];
        const clean = cleanKeys({ ...keys, zoom })!;
        updates.videoTransform = { ...job.videoTransform, keys: clean };
        on.zoom = clean.zoom;
        done.push(`Zoom cut: ${times.length}, where lines start`);
      } else needs.push({ row: 'pace', text: ctx.starts.length > 1 ? 'No line starts far enough from the last for a zoom cut' : 'Zoom cuts go where lines start: this video has no lines yet' });
    }
  }
  if (parts.look) {
    if (job.videoLooks?.length) needs.push({ row: 'look', text: 'This video has a colour of its own: left as it is' });
    else {
      const look: VideoLook = { ...parts.look, id: ctx.newId(), start: ms(start), end: ms(end) };
      updates.videoLooks = [look];
      on.lookId = look.id;
      done.push(said('look'));
    }
  }
  let render = off.render;
  if (parts.music) {
    const track = musicTrack(job, end - start);
    if (!track) needs.push({ row: 'music', text: 'Music: this project has none yet' });
    else {
      const { gainDb } = parts.music;
      if (track.gainDb !== gainDb) {
        updates.syncAudioTracks = job.syncAudioTracks!.map((t) => (t === track ? { ...t, gainDb } : t));
        // In the same change, so the dub is made again with it.
        updates.syncEdits = job.syncEdits;
        on.music = { track: track.id, put: gainDb, was: track.gainDb };
        render = true;
      }
      done.push(said('music'));
    }
  }
  updates.videoFormat = on;
  return { updates, render, done, needs };
};

/**
 * The caption limits the app should have now that a project's format went from
 * `was` to `is`: put on, taken off, or either by Undo. The limits are the
 * app's, not the project's, so Undo alone would leave them. Null when they
 * stay, as they do once the user has set them by hand.
 */
export const cuesAfter = (was: PutFormat | null | undefined, is: PutFormat | null | undefined, now: FormatCues): FormatCues | null => {
  if (is?.cues) return same(is.cues.put, was?.cues?.put) || same(is.cues.put, now) ? null : is.cues.put;
  if (!was?.cues || (is && was.kept) || !same(now, was.cues.put)) return null;
  return was.cues.was;
};

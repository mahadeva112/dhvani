import { useSyncExternalStore } from 'react';
import type { BatchJob } from '../types';
import { apiGet, apiGetBlob, apiJson, apiPutBlob } from './apiClient.ts';
import { fontDrawsScript, fontInstalled, textScript } from './fontScript.ts';
import { isEditOnly } from './editOnly.ts';
import { LOGO_SIZES, SAID_LOOKS, cleanFormat, cleanParts, fadeName, findFormat, partsOfSpec, putFormat, readFormat, withLanguageFonts, type EditFormat, type FormatParts, type PutContext, type PutResult } from './formats.ts';
import { FONT_LANGUAGES, fontLanguage, languageOfWords } from './languageFonts.ts';
import { loadTimelineAudio } from './originalAudio.ts';
import { READY_FORMATS } from './readyFormats.ts';
import { cuesOf, loadSrtOptions, srtOptionsFor } from './srtService.ts';
import { syncedSegments } from './syncService.ts';

/*
 * The formats kept on this computer (server/lib/formats.js), one list for the
 * whole page: the Formats window, Video edit's Format page and AI apps. What
 * a format is and does is in services/formats.ts.
 */

interface Kept {
  rev: number;
  formats: EditFormat[];
}
let kept: Kept = { rev: 0, formats: [] };
const listeners = new Set<() => void>();
const show = (next: Kept) => {
  kept = { rev: next.rev, formats: next.formats.map(cleanFormat).filter((f): f is EditFormat => f !== null) };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const formatsNow = () => kept.formats;
/** The user's own first, then the ones that come with Dhvani. */
export const withReady = (own: EditFormat[]) => [...own, ...READY_FORMATS];
/** The format a name means among all of them: the user's own comes before one that comes with Dhvani. */
export const findAnyFormat = (own: EditFormat[], asked: string) => findFormat(withReady(own), asked) ?? findFormat(own, asked) ?? findFormat(READY_FORMATS, asked);
export const useFormats = () => useSyncExternalStore(subscribe, formatsNow);
export const loadFormats = async () => {
  show(await apiGet<Kept>('/formats'));
  return kept.formats;
};

let line: Promise<unknown> = Promise.resolve();
/** Makes one change of the list and keeps it. Changed in another window meanwhile, it is made again on that. */
export const changeFormats = (change: (now: EditFormat[]) => EditFormat[]): Promise<void> => {
  const run = async () => {
    // As they are now: the page may not have asked for them yet, and must never write over them.
    await loadFormats();
    for (let tries = 0; ; tries++) {
      const next = change(kept.formats);
      if (next === kept.formats) return;
      try {
        show(await apiJson<Kept>('/formats', { method: 'PUT', body: { rev: kept.rev, formats: next }, retry: false }));
        return;
      } catch (err) {
        if (tries >= 3 || (err as { code?: string })?.code !== 'formats_changed') throw err;
        await loadFormats();
      }
    }
  };
  const mine = line.then(run, run);
  line = mine.catch(() => {});
  return mine;
};
/** Kept in its own place when it is there already, else first. */
export const saveFormat = (format: EditFormat) => {
  const clean = cleanFormat(format);
  if (!clean) throw new Error('A format needs a name and at least one part, or a rule in words.');
  return changeFormats((now) => (now.some((f) => f.id === clean.id) ? now.map((f) => (f.id === clean.id ? clean : f)) : [clean, ...now]));
};
export const deleteFormat = (id: string) => changeFormats((now) => now.filter((f) => f.id !== id));

/* ---------- said in words ---------- */

export interface Said {
  name: string;
  parts: FormatParts;
  rules: string;
  uses: string;
  ask: string;
}
/** What the user said, as a format's parts; over `on` when they are changing one. Uses the AI model set in Dhvani. */
export const understandFormat = async (say: string, on: { parts: FormatParts; rules: string; uses: string } | null, signal?: AbortSignal): Promise<Said> => {
  const now = on && { ...on.parts, logo: on.parts.logo && { ...on.parts.logo, data: undefined }, card: on.parts.card && { seconds: on.parts.card.seconds }, rules: on.rules, uses: on.uses };
  const said = await apiJson<{ name: string; spec: unknown; rules: string; uses?: string; ask: string }>('/formats/understand', {
    body: { say, looks: SAID_LOOKS, names: formatsNow().map((f) => f.name), ...(now && { now }) },
    signal,
    retry: false,
  });
  const parts = partsOfSpec(said.spec, on?.parts);
  return { name: said.name, parts: on ? parts : withLanguageFonts(parts), rules: said.rules || on?.rules || '', uses: said.uses || on?.uses || '', ask: said.ask };
};

/* ---------- the logo's picture ---------- */

const LOGO_SIDE = 1280;
/** A picture as a format keeps it: no bigger than it is ever shown, its clear parts kept. */
const readLogo = async (file: Blob) => {
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) throw new Error('That picture could not be read. Use a PNG, JPG or WebP.');
  const share = Math.min(1, LOGO_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(picture.width * share));
  canvas.height = Math.max(1, Math.round(picture.height * share));
  canvas.getContext('2d')!.drawImage(picture, 0, 0, canvas.width, canvas.height);
  const [w, h] = [picture.width, picture.height];
  picture.close();
  return { data: canvas.toDataURL('image/png'), w, h };
};
export const logoData = async (file: Blob) => (await readLogo(file)).data;
/** A picture given for a format's logo. One made as big as a frame is an end card and fills it; any other is a logo, and is not blown up. */
export const withLogo = async (parts: FormatParts, file: File): Promise<FormatParts> => {
  const { data, w, h } = await readLogo(file);
  const card = Math.max(w, h) >= 1000 && [16 / 9, 9 / 16, 1, 4 / 5].some((shape) => Math.abs(w / h - shape) < 0.04);
  const was = parts.logo;
  return { ...parts, logo: { seconds: 2, all: false, ...was, transform: was?.transform ?? { zoom: card && !was?.all ? LOGO_SIZES.full : was?.all ? LOGO_SIZES.small : LOGO_SIZES.medium }, name: file.name, data } };
};
/** The logo as a file for the timeline; null when the format has no picture for it. */
export const logoFile = (parts: FormatParts): File | null => {
  const { data = '', name = '' } = parts.logo ?? {};
  const [head, body] = data.split(',');
  if (!body) return null;
  const type = head.slice(5, head.indexOf(';'));
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return new File([bytes], `${name.replace(/\.[^.]+$/, '') || 'Logo'}.${type.slice(6).replace('jpeg', 'jpg')}`, { type });
};

/* ---------- the end card's file ---------- */

/** Biggest end card, bytes: they are a few seconds long. */
const CARD_BYTES = 100_000_000;
export const stillOf = (picture: CanvasImageSource, w: number, h: number) => {
  const canvas = document.createElement('canvas');
  const share = Math.min(1, 320 / Math.max(w, h));
  canvas.width = Math.max(1, Math.round(w * share));
  canvas.height = Math.max(1, Math.round(h * share));
  canvas.getContext('2d')!.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
};
/** A video's length, size and a still from its middle; null when it cannot be read here. */
export const readCardVideo = (file: File) =>
  new Promise<{ duration: number; data: string; w: number; h: number } | null>((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement('video');
    const done = (v: { duration: number; data: string; w: number; h: number } | null) => {
      clearTimeout(timer);
      el.onloadeddata = el.onseeked = el.onerror = null;
      el.removeAttribute('src');
      el.load();
      URL.revokeObjectURL(url);
      resolve(v);
    };
    const timer = setTimeout(() => done(null), 15000);
    el.muted = true;
    el.preload = 'auto';
    el.onerror = () => done(null);
    el.onloadeddata = () => {
      if (!(el.duration > 0) || !Number.isFinite(el.duration) || !el.videoWidth) return done(null);
      el.onseeked = () => done({ duration: el.duration, data: stillOf(el, el.videoWidth, el.videoHeight), w: el.videoWidth, h: el.videoHeight });
      el.currentTime = el.duration / 2;
    };
    el.src = url;
  });
/** A picture or a short video given for a format's end card, kept beside the formats. */
export const withCard = async (parts: FormatParts, file: File): Promise<FormatParts> => {
  if (file.size > CARD_BYTES) throw new Error(`${file.name} is over 100 MB. An end card is a few seconds: use a smaller file.`);
  const video = file.type.startsWith('video/') || /\.(mp4|mov|m4v|webm)$/i.test(file.name);
  const picture = video ? null : await createImageBitmap(file).catch(() => null);
  const read = video ? await readCardVideo(file) : picture && { duration: undefined, data: stillOf(picture, picture.width, picture.height) };
  picture?.close();
  if (!read) throw new Error(`${file.name} could not be read. Use a PNG, JPG or WebP picture, or an MP4, MOV or WebM video.`);
  const { id } = await apiPutBlob<{ id: string }>(`/formats/cards?name=${encodeURIComponent(`card${/\.[^.]+$/.exec(file.name)?.[0] ?? (video ? '.mp4' : '.png')}`)}`, file);
  // A picture stays as long as it did; a video plays whole.
  const seconds = video ? read.duration! : parts.card?.kind === 'image' ? parts.card.seconds : 3;
  return cleanParts({ ...parts, card: { name: file.name, kind: video ? 'video' : 'image', file: id, data: read.data, duration: read.duration, seconds } });
};
/** The end card for a timeline, a video's sound with it; null when the format has none, or its file is gone. */
export const cardOf = async ({ card }: FormatParts): Promise<PutContext['card']> => {
  if (!card?.file) return null;
  const blob = await apiGetBlob(`/formats/cards/${card.file}`).catch((err) => {
    if (err?.status === 404) return null;
    throw err;
  });
  if (!blob) return null;
  const ext = card.file.slice(card.file.lastIndexOf('.'));
  const type = blob.type || (card.kind === 'video' ? 'video/mp4' : 'image/png');
  const file = new File([blob], `${card.name.replace(/\.[^.]+$/, '') || 'End card'}${ext}`, { type });
  const heard = card.kind === 'video' ? await loadTimelineAudio(file, card.duration ?? 0, new AbortController().signal).catch(() => null) : null;
  return { file, sound: heard && { name: file.name, blob: heard.blob, duration: heard.buffer.duration, sampleRate: heard.buffer.sampleRate, channels: heard.buffer.numberOfChannels } };
};

/* ---------- the bottom fade ---------- */

/** Paints it over a w × h picture: nothing at its top, black at the bottom edge, with no line where it starts. */
export const paintFade = (ctx: CanvasRenderingContext2D, height: number, strength: number, w: number, h: number) => {
  const shade = ctx.createLinearGradient(0, h * (1 - height), 0, h);
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    shade.addColorStop(t, `rgba(0,0,0,${(strength * t * t * (3 - 2 * t)).toFixed(4)})`);
  }
  ctx.fillStyle = shade;
  ctx.fillRect(0, h * (1 - height), w, h * height);
};
/** A picture in the video's own shape, so it goes from edge to edge. */
export const framePicture = (name: string, aspect: number, paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): File => {
  const canvas = document.createElement('canvas');
  canvas.height = aspect < 1 ? 1280 : 720;
  canvas.width = Math.max(2, Math.round(canvas.height * aspect));
  paint(canvas.getContext('2d')!, canvas.width, canvas.height);
  const bytes = Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), (c) => c.charCodeAt(0));
  return new File([bytes], name, { type: 'image/png' });
};

/* ---------- on a project ---------- */

/** Whether a font of this computer draws a language's own letters. */
export const drawsLanguage = (font: string, language: string): boolean => {
  const script = textScript(FONT_LANGUAGES[language]?.words);
  return script ? fontDrawsScript(font, script) : fontInstalled(font);
};
/** The fonts a project was given, for the language they are on; the system's own face was never picked. */
const fontsOf = (job: BatchJob, parts: FormatParts): FormatParts => {
  const language = fontLanguage(job.language);
  const picked = (font: string | undefined, l: string | null): Record<string, string> => (l && font && !/^nirmala/i.test(font) && drawsLanguage(font, l) ? { [l]: font } : {});
  const title = parts.title && job.videoTexts?.find((t) => t.x === parts.title!.x && t.y === parts.title!.y);
  return { ...parts, fonts: { title: picked(parts.title?.look.font, languageOfWords(textScript(title?.text)?.name ?? null, language)), captions: picked(parts.captions?.font, language) } };
};
/** A project's format, its logo's picture and its end card in it. */
export const formatOfProject = async (job: BatchJob, length: number): Promise<FormatParts> => {
  const { parts: read, logoFile: file, cardFile } = readFormat(job, { length, cues: cuesOf(srtOptionsFor(job)) });
  let parts = fontsOf(job, read);
  if (parts.card && cardFile) {
    const was = parts.card;
    // One that cannot be kept leaves its row asking for a file.
    const kept = await withCard(parts, cardFile).catch(() => null);
    if (kept) parts = cleanParts({ ...parts, card: { ...kept.card, ...was, file: kept.card!.file, data: kept.card!.data } });
  }
  if (!parts.logo || !file) return parts;
  return { ...parts, logo: { ...parts.logo, data: await logoData(file).catch(() => '') } };
};
/** What putting `format` on a project needs from it. */
export const putContext = (job: BatchJob, format: EditFormat, length: number, { aspect, ...words }: Pick<PutContext, 'title' | 'sub' | 'card'> & { /** The picture's shape, width / height. */ aspect: number }): PutContext => {
  const segments = job.segments ?? [];
  const { fade } = format.parts;
  // Edit only has a silent dub with no lines in it: what is said is the video's own transcript.
  const said = job.syncReport && !isEditOnly(job) ? syncedSegments(segments, job.syncReport) : segments;
  return { ...words, length, starts: said.map((s) => Number(s.startTime)).filter(Number.isFinite), captioned: Boolean(job.syncReport?.units.length), language: fontLanguage(job.language), draws: drawsLanguage, aspect, cues: cuesOf(loadSrtOptions()), logo: logoFile(format.parts), fade: fade ? framePicture(fadeName(fade.height), aspect, (ctx, w, h) => paintFade(ctx, fade.height, 1, w, h)) : null, black: words.card ? framePicture('Black.png', aspect, (ctx, w, h) => ctx.fillRect(0, 0, w, h)) : null, newId: () => crypto.randomUUID() };
};
/**
 * A format put on the open project, as one step of Undo: on the project as it
 * is once the end card's file has come. Null when another project or timeline
 * was opened meanwhile, and nothing was put on.
 */
export const putOnVideo = async (
  project: BatchJob,
  format: EditFormat,
  words: { title: string; sub: string },
  /** The timeline, seconds, and the picture's shape, as they are by then. */
  room: () => { length: number; aspect: number },
  apply: (change: (job: BatchJob) => { updates: Partial<BatchJob>; render?: boolean }, label: string) => void,
  signal?: AbortSignal
): Promise<PutResult | null> => {
  const card = await cardOf(format.parts);
  signal?.throwIfAborted();
  const { length, aspect } = room();
  let put: PutResult | null = null;
  apply((job) => {
    if (job.id !== project.id || job.videoTimelines?.current !== project.videoTimelines?.current) return { updates: {} };
    put = putFormat(job, format, putContext(job, format, length, { ...words, card, aspect }));
    return { updates: put.updates, render: put.render };
  }, `Format: ${format.name}`);
  return put;
};

/* ---------- as a file, for the team ---------- */

const FILE_FORMAT = 'dhvani-formats';
/** A data URL's bytes; fetch() of one is refused by the app's own page rules. */
const blobOf = (url: string) => {
  const [head, body] = url.split(',');
  return new Blob([Uint8Array.from(atob(body), (c) => c.charCodeAt(0))], { type: /^data:([^;]+)/.exec(head)?.[1] ?? '' });
};
const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
/** The formats as one file, their end cards in it. */
export const formatsFile = async (formats: EditFormat[], now = new Date()) => {
  const cards: Record<string, string> = {};
  for (const { parts } of formats) {
    const id = parts.card?.file;
    if (id && !cards[id]) cards[id] = await apiGetBlob(`/formats/cards/${id}`).then(dataUrl).catch(() => '');
  }
  return {
    name: formats.length === 1 ? `${formats[0].name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Format'}.dhvaniformat.json` : `dhvani-formats-${now.toISOString().slice(0, 10)}.json`,
    text: JSON.stringify({ format: FILE_FORMAT, version: 1, formats, cards }, null, 1),
  };
};
/** A colleague's formats, to add beside one's own. */
export const readFormatsFile = async (text: string, newId: () => string): Promise<EditFormat[]> => {
  let data: { format?: string; formats?: unknown[]; cards?: Record<string, string> } | null;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    data = null;
  }
  if (data?.format !== FILE_FORMAT || !Array.isArray(data.formats)) throw new Error('This is not a Dhvani formats file.');
  const found = data.formats.map(cleanFormat).filter((f): f is EditFormat => f !== null).map((f) => ({ ...f, id: newId() }));
  for (const f of found) {
    const { card } = f.parts;
    if (!card?.file) continue;
    const given = data.cards?.[card.file];
    // Kept here under the name its bytes give it; without them the format asks for the card.
    const id = typeof given === 'string' && /^data:[\w/.+-]+;base64,/.test(given)
      ? await Promise.resolve(given).then(blobOf).then((blob) => apiPutBlob<{ id: string }>(`/formats/cards?name=${card.file}`, blob)).then((r) => r.id).catch(() => '')
      : '';
    f.parts = { ...f.parts, card: { ...card, file: id } };
  }
  return found;
};

/* ---------- opened from anywhere ---------- */

export const OPEN_FORMATS_EVENT = 'dhvani:open-formats';
/** Opens the Formats window: its list, or a new one read from the open project. */
export const openFormatsWindow = (start: 'list' | 'project' = 'list') => window.dispatchEvent(new CustomEvent(OPEN_FORMATS_EVENT, { detail: { start } }));
export const USE_FORMAT_EVENT = 'dhvani:use-format';
const PICK_KEY = 'dhvani.format.pick';
/** The format picked last on Video edit's Format page. */
export const pickedFormat = () => {
  try {
    return localStorage.getItem(PICK_KEY) ?? '';
  } catch {
    return '';
  }
};
export const pickFormat = (id: string) => {
  try {
    localStorage.setItem(PICK_KEY, id);
  } catch {
    // Picked by hand then.
  }
};
let asked = false;
/** Opens Video edit's Format page with this one picked (App.tsx goes to Video edit). */
export const showFormatOnVideo = (id: string) => {
  pickFormat(id);
  asked = true;
  window.dispatchEvent(new Event(USE_FORMAT_EVENT));
};
/** Whether the Format page was asked for and is not open yet; asked once. */
export const formatPageAsked = () => {
  const was = asked;
  asked = false;
  return was;
};

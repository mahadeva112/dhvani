import { useSyncExternalStore } from 'react';
import type { BatchJob } from '../types';
import { apiGet, apiJson } from './apiClient.ts';
import { fontDrawsScript, fontInstalled, textScript } from './fontScript.ts';
import { isEditOnly } from './editOnly.ts';
import { LOGO_SIZES, SAID_LOOKS, cleanFormat, partsOfSpec, readFormat, withLanguageFonts, type EditFormat, type FormatCues, type FormatParts, type PutContext } from './formats.ts';
import { FONT_LANGUAGES, fontLanguage, languageOfWords } from './languageFonts.ts';
import { loadSrtOptions, saveSrtOptions, type SrtOptions } from './srtService.ts';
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
  ask: string;
}
/** What the user said, as a format's parts; over `on` when they are changing one. Uses the AI model set in Dhvani. */
export const understandFormat = async (say: string, on: { parts: FormatParts; rules: string } | null, signal?: AbortSignal): Promise<Said> => {
  const now = on && { ...on.parts, logo: on.parts.logo && { ...on.parts.logo, data: undefined }, rules: on.rules };
  const said = await apiJson<{ name: string; spec: unknown; rules: string; ask: string }>('/formats/understand', {
    body: { say, looks: SAID_LOOKS, names: formatsNow().map((f) => f.name), ...(now && { now }) },
    signal,
    retry: false,
  });
  const parts = partsOfSpec(said.spec, on?.parts);
  return { name: said.name, parts: on ? parts : withLanguageFonts(parts), rules: said.rules || on?.rules || '', ask: said.ask };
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

/* ---------- on a project ---------- */

const cuesOf = (o: SrtOptions): FormatCues => ({ words: o.maxWordsPerLine, lines: o.maxLinesPerCue, seconds: o.maxDurationSeconds, chars: o.maxCharsPerLine });
export const cuesNow = () => cuesOf(loadSrtOptions());
/** Gives the app these caption limits; the caller tells the page (SRT_OPTIONS_EVENT). */
export const putCues = ({ words, lines, seconds, chars }: FormatCues) => {
  const now = loadSrtOptions();
  saveSrtOptions({ ...now, maxWordsPerLine: words ?? now.maxWordsPerLine, maxLinesPerCue: lines ?? now.maxLinesPerCue, maxDurationSeconds: seconds ?? now.maxDurationSeconds, maxCharsPerLine: chars ?? now.maxCharsPerLine });
};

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
/** A project's format, the logo's picture in it. */
export const formatOfProject = async (job: BatchJob, length: number): Promise<FormatParts> => {
  const { parts: read, logoFile: file } = readFormat(job, { length, cues: cuesNow() });
  const parts = fontsOf(job, read);
  if (!parts.logo || !file) return parts;
  return { ...parts, logo: { ...parts.logo, data: await logoData(file).catch(() => '') } };
};
/** What putting `format` on a project needs from it. */
export const putContext = (job: BatchJob, format: EditFormat, length: number, words: { title?: string; sub?: string }): PutContext => {
  const segments = job.segments ?? [];
  // Edit only has a silent dub with no lines in it: what is said is the video's own transcript.
  const said = job.syncReport && !isEditOnly(job) ? syncedSegments(segments, job.syncReport) : segments;
  return { ...words, length, starts: said.map((s) => Number(s.startTime)).filter(Number.isFinite), captioned: Boolean(job.syncReport?.units.length), language: fontLanguage(job.language), draws: drawsLanguage, cues: cuesNow(), logo: logoFile(format.parts), newId: () => crypto.randomUUID() };
};

/* ---------- as a file, for the team ---------- */

const FILE_FORMAT = 'dhvani-formats';
export const formatsFile = (formats: EditFormat[], now = new Date()) => ({
  name: formats.length === 1 ? `${formats[0].name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Format'}.dhvaniformat.json` : `dhvani-formats-${now.toISOString().slice(0, 10)}.json`,
  text: JSON.stringify({ format: FILE_FORMAT, version: 1, formats }, null, 1),
});
/** A colleague's formats, to add beside one's own. */
export const readFormatsFile = (text: string, newId: () => string): EditFormat[] => {
  let data: { format?: string; formats?: unknown[] } | null;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    data = null;
  }
  if (data?.format !== FILE_FORMAT || !Array.isArray(data.formats)) throw new Error('This is not a Dhvani formats file.');
  return data.formats.map(cleanFormat).filter((f): f is EditFormat => f !== null).map((f) => ({ ...f, id: newId() }));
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

import { useSyncExternalStore } from 'react';
import { TRAIT_GROUPS, type Place, type Style, type TraitKey } from './myStyle.ts';
import type { SrtOptions } from './srtService.ts';
import type { CaptionStyle } from './captionStyle.ts';
import { LIST_KINDS, type ListKind } from './exportView.ts';
import type { Ticks } from './exportTicks.ts';
import { apiGet, apiJson, setMemoryHeader } from './apiClient.ts';

/*
 * Memory (Tools and settings › Memory): what the app knows of how the user
 * works, from the translation to the export. The server keeps it
 * (server/lib/memory.js) and puts the wishes in words into the AI's work; the
 * settings among it are put on here, as a project starts.
 *
 * Two older memories are shown in the same window and keep their own homes:
 * the corrected lines and words of a language (learnedLines.ts), and My style
 * (myStyle.ts).
 */

export type MemoryArea = 'src' | 'tr' | 'dub' | 'subs' | 'edit' | 'exp';
export const MEMORY_AREAS: { id: MemoryArea; label: string }[] = [
  { id: 'src', label: 'Source & voice' },
  { id: 'tr', label: 'Translation' },
  { id: 'dub', label: 'Dub & sync' },
  { id: 'subs', label: 'Subtitles' },
  { id: 'edit', label: 'Video edit' },
  { id: 'exp', label: 'Export' },
];

/** A setting to put on; an item without one is a wish in words. */
export type MemorySet =
  | { kind: 'word'; language: string; word: string; say: string }
  | { kind: 'voice'; speaker: string; voiceId: string; voice?: string }
  | { kind: 'expression'; value: 'off' | 'neutral' | 'natural' }
  | { kind: 'sync'; preset: SyncPresetId }
  | { kind: 'srt'; options: SrtPart }
  | { kind: 'captions'; style: Partial<CaptionStyle> }
  | { kind: 'export'; ticks: Ticks }
  | { kind: 'style'; key: TraitKey; value: unknown };
export type SyncPresetId = 'short' | 'natural' | 'long' | 'vlong';
export type SrtPart = Partial<Pick<SrtOptions, 'maxWordsPerLine' | 'maxLinesPerCue' | 'maxCharsPerLine' | 'maxDurationSeconds' | 'includePunctuation'>>;

export interface MemoryItem {
  id: string;
  area: MemoryArea;
  text: string;
  how: 'told' | 'seen';
  /** What was seen ("Given in 3 projects"). */
  seen: string;
  /** `all`, `lang:Hindi`, `person:Sadhguru` or `reels`. */
  scope: string;
  on: boolean;
  at: number;
  set?: MemorySet;
}
export interface SeenEvent {
  family: string;
  key: string;
  project: string;
  at: number;
}
export interface Memory {
  rev: number;
  on: boolean;
  items: MemoryItem[];
  /** Said no to: not asked again. */
  refused: string[];
  log: SeenEvent[];
}

/* ---------- for which project ---------- */

export interface MemoryAbout {
  language: string;
  people: string[];
  reels: boolean;
  /** Items turned off in this project alone. */
  off: string[];
}
/** What a project keeps of the memory: what is off in it, which settings were put on, and what they took the place of. */
export interface ProjectMemory {
  off: string[];
  done?: string[];
  base?: Partial<Record<StartKind, unknown>>;
}

const plainName = (s: string) => s.toLowerCase().replace(/sadh?guru/g, 'sadhguru').replace(/[^\p{L}\p{M}\p{N}]/gu, '');
const samePerson = (a: string, b: string) => plainName(a) === plainName(b) || (plainName(a) === 'sadhguru' && plainName(b).includes('sadhguru'));
/** Whether an item is for a project, as the server judges it. */
export const itemFits = (item: MemoryItem, about: MemoryAbout) => {
  if (!item.on || about.off.includes(item.id)) return false;
  if (item.scope === 'all') return true;
  if (item.scope === 'reels') return about.reels;
  const at = item.scope.indexOf(':');
  const name = item.scope.slice(at + 1);
  return item.scope.slice(0, at) === 'lang' ? name === about.language : about.people.some((p) => samePerson(name, p));
};
/** The narrower an item's projects, the later it is put on: what was said of one person wins over what was said of all. */
export const narrow = (scope: string) => (scope === 'all' ? 0 : scope.startsWith('lang:') ? 1 : scope === 'reels' ? 2 : 3);
export const inOrder = (items: MemoryItem[]) => [...items].sort((a, b) => narrow(a.scope) - narrow(b.scope) || a.at - b.at);

export const scopeLabel = (scope: string) =>
  scope === 'all' ? 'Every project' : scope === 'reels' ? 'Reels (9:16)' : scope.startsWith('person:') ? `${scope.slice(7)}’s videos` : scope.slice(5);
/** Which projects an item can be for: all, the dub language, the people here and Sadhguru, reels, and what it is for now. */
export const scopesFor = (about: Pick<MemoryAbout, 'language' | 'people'>, now?: string) =>
  [...new Set(['all', ...(about.language ? [`lang:${about.language}`] : []), 'person:Sadhguru', ...about.people.filter((p) => !samePerson('Sadhguru', p) && !isGenericName(p)).map((p) => `person:${p}`), 'reels', ...(now ? [now] : [])])].map((value) => ({ value, label: scopeLabel(value) }));

/** A name that says nothing of who it is ("Speaker 2", "Host"): the next project's is someone else. */
export const isGenericName = (name: string) => !name.trim() || /^(speaker|narrator|host|guest|voice|man|woman|person|unknown|main)?[\s_-]*\d*$/i.test(name.trim());

/* ---------- a setting made safe ---------- */

const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
const hex = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined);
const str = (v: unknown, max = 80) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const pick = <T extends string>(v: unknown, of: readonly T[]) => (of.includes(v as T) ? (v as T) : undefined);

const styleValue = (key: TraitKey, v: unknown, motions?: ReadonlySet<string>): unknown => {
  const o = obj(v);
  if (key === 'place') {
    const [h, w] = [pick(o.h, ['left', 'center', 'right'] as const), pick(o.v, ['top', 'middle', 'bottom'] as const)];
    return h && w ? ({ h, v: w, mx: num(o.mx, -0.5, 0.5) ?? (h === 'center' ? 0 : 0.06), my: num(o.my, -0.5, 0.5) ?? (w === 'middle' ? 0 : 0.09) } satisfies Place) : undefined;
  }
  if (key === 'size') return num(v, 3, 16);
  if (key === 'color') return hex(v);
  if (key === 'pace') return num(v, 0.8, 12);
  if (key === 'noAi') return v === true ? true : undefined;
  if (key === 'key') {
    // As My style keeps it, or as the AI says it.
    if (o.look) return { look: obj(o.look), own: o.own === true };
    const [color, scale] = [hex(o.color), num(o.scale, 1, 3)];
    return color || scale || o.own === true ? { look: { ...(color && { color }), ...(scale && scale > 1 && { scale }) }, own: o.own === true } : undefined;
  }
  if (key === 'motion') {
    const animIn = str(o.animIn, 40);
    if (!animIn || (motions && !motions.has(animIn))) return undefined;
    return { animOut: 'fade', loop: 'none', animSeconds: 0.6, outSeconds: 0.3, loopSpeed: 1, ...o, animIn };
  }
  return v ?? undefined;
};
const STYLE_KEYS = TRAIT_GROUPS.flatMap((g) => g.keys);

/** A setting as the app can put it on, or null: from the AI, a file, or an older version. */
export const cleanSet = (raw: unknown, known: { voices?: ReadonlyMap<string, string>; motions?: ReadonlySet<string> } = {}): MemorySet | null => {
  const r = obj(raw);
  switch (r.kind) {
    case 'word': {
      const [language, word, say] = [str(r.language, 40), str(r.word), str(r.say)];
      return language && word && say && word !== say ? { kind: 'word', language, word, say } : null;
    }
    case 'voice': {
      const [speaker, voiceId] = [str(r.speaker), str(r.voiceId)];
      if (!speaker || !voiceId || (known.voices && !known.voices.has(voiceId))) return null;
      const voice = known.voices?.get(voiceId) ?? str(r.voice);
      return { kind: 'voice', speaker, voiceId, ...(voice && { voice }) };
    }
    case 'expression': {
      const value = pick(r.value, ['off', 'neutral', 'natural'] as const);
      return value ? { kind: 'expression', value } : null;
    }
    case 'sync': {
      const preset = pick(r.preset, ['short', 'natural', 'long', 'vlong'] as const);
      return preset ? { kind: 'sync', preset } : null;
    }
    case 'srt': {
      const o = obj(r.options);
      const whole = (v: unknown, lo: number, hi: number) => {
        const n = num(v, lo, hi);
        return n === undefined ? undefined : Math.round(n);
      };
      const options = Object.fromEntries(
        Object.entries({ maxLinesPerCue: whole(o.maxLinesPerCue, 1, 3), maxCharsPerLine: whole(o.maxCharsPerLine, 15, 50), maxWordsPerLine: whole(o.maxWordsPerLine, 1, 15), maxDurationSeconds: num(o.maxDurationSeconds, 1, 10), includePunctuation: typeof o.includePunctuation === 'boolean' ? o.includePunctuation : undefined }).filter(([, v]) => v !== undefined)
      ) as SrtPart;
      return Object.keys(options).length ? { kind: 'srt', options } : null;
    }
    case 'captions':
      return Object.keys(obj(r.style)).length ? { kind: 'captions', style: obj(r.style) as Partial<CaptionStyle> } : null;
    case 'export': {
      // As the AI names them ("video:reels"), or as the window keeps them.
      const files = Array.isArray(r.files) ? r.files.map((f) => str(f, 60)) : [];
      const t = obj(r.ticks);
      const picks: Ticks['picks'] = {};
      for (const kind of LIST_KINDS) {
        const own = obj(t.picks)[kind];
        const ids = files.length ? files.filter((f) => f.startsWith(`${kind}:`)).map((f) => f.slice(kind.length + 1)) : Array.isArray(own) ? own.map((x) => str(x, 60)).filter(Boolean) : [];
        if (ids.length) picks[kind] = ids;
      }
      const on = files.length ? LIST_KINDS.filter((k) => picks[k]) : LIST_KINDS.filter((k) => Array.isArray(t.on) && (t.on as unknown[]).includes(k));
      return on.length ? { kind: 'export', ticks: { on: on as ListKind[], picks } } : null;
    }
    case 'style': {
      const key = pick(r.key, STYLE_KEYS);
      const value = key && styleValue(key, r.value, known.motions);
      return key && value !== undefined ? { kind: 'style', key, value } : null;
    }
    default:
      return null;
  }
};

/** An item as it can be shown and used; null when nothing would come of it. */
export const cleanMemoryItem = (raw: unknown): MemoryItem | null => {
  const it = obj(raw);
  const [id, text] = [str(it.id), str(it.text, 300)];
  const area = pick(it.area, MEMORY_AREAS.map((a) => a.id));
  if (!id || !text || !area) return null;
  const set = it.set ? cleanSet(it.set) : null;
  if (!set && (it.set || (area !== 'tr' && area !== 'edit'))) return null;
  return { id, area, text, how: it.how === 'seen' ? 'seen' : 'told', seen: str(it.seen, 160), scope: str(it.scope) || 'all', on: it.on !== false, at: Number(it.at) || 0, ...(set && { set }) };
};

/* ---------- put on as a project starts ---------- */

/** The settings a project is started with; words, voices and Story's looks are read as they are needed. */
export type StartKind = 'expression' | 'sync' | 'srt' | 'captions' | 'export';
const START_KINDS = new Set<string>(['expression', 'sync', 'srt', 'captions', 'export']);
export const startKindOf = (item: Pick<MemoryItem, 'set'>): StartKind | null => (item.set && START_KINDS.has(item.set.kind) ? (item.set.kind as StartKind) : null);

/** One kind of setting over what was there before the memory: every item that fits, the narrowest last. */
export const settled = (kind: StartKind, base: unknown, items: MemoryItem[]): unknown =>
  inOrder(items.filter((it) => it.set?.kind === kind)).reduce((now, { set }) => {
    if (set?.kind === 'srt') return { ...obj(now), ...set.options };
    if (set?.kind === 'captions') return { ...obj(now), ...set.style };
    if (set?.kind === 'expression') return set.value;
    if (set?.kind === 'sync') return set.preset;
    if (set?.kind === 'export') return set.ticks;
    return now;
  }, base);

/** What stands behind the memory's setting: what was there, or the app's own where that was the same already. */
const behind = (kind: StartKind, now: unknown, usual: unknown, items: MemoryItem[]): unknown => {
  const alike = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if (kind !== 'srt') return alike(settled(kind, now, items), now) ? usual : now;
  const [was, own] = [obj(now), obj(usual)];
  const said = items.flatMap((it) => (it.set?.kind === 'srt' ? Object.entries(it.set.options) : []));
  return { ...was, ...Object.fromEntries(said.filter(([k, v]) => was[k] === v && k in own).map(([k]) => [k, own[k]])) };
};

export interface StartPlan {
  /** Each kind that changes, and what it becomes. */
  put: Partial<Record<StartKind, unknown>>;
  memory: ProjectMemory;
}
/**
 * What a project's settings become for the items that fit it now. Only kinds
 * with an item not put on yet, or one turned off or gone since, are touched:
 * a setting the user changes by hand afterwards stays theirs. `read`: what is
 * set now, asked for once, before the memory first changes it. Set to the very
 * same already (it is what the last project had), it is `usual`, the app's own,
 * that stands behind it: turned off, the item has to stop doing something.
 */
export const startPlan = (items: MemoryItem[], about: MemoryAbout, memory: ProjectMemory, read: (kind: StartKind) => unknown, usual: (kind: StartKind) => unknown): StartPlan | null => {
  const fitting = items.filter((it) => startKindOf(it) && itemFits(it, about));
  const ids = new Set(fitting.map((it) => it.id));
  const done = memory.done ?? [];
  const base = { ...memory.base };
  const kinds = new Set<StartKind>([...fitting.filter((it) => !done.includes(it.id)).map((it) => startKindOf(it)!), ...done.filter((id) => !ids.has(id)).flatMap((id) => items.filter((it) => it.id === id).map((it) => startKindOf(it)!))]);
  if (!kinds.size) return null;
  const put: StartPlan['put'] = {};
  for (const kind of kinds) {
    if (!(kind in base)) base[kind] = behind(kind, read(kind) ?? null, usual(kind) ?? null, fitting);
    put[kind] = settled(kind, base[kind], fitting);
  }
  return { put, memory: { ...memory, done: [...ids], base } };
};

type VoiceEngine = 'elevenlabs' | 'cartesia';
/** As services/cartesiaService.ts tells them apart. */
const engineOf = (voiceId: string): VoiceEngine => (voiceId.startsWith('cartesia:') ? 'cartesia' : 'elevenlabs');
const ofLanguage = (scope: string) => (scope.startsWith('lang:') ? 1 : 0);
/**
 * Whose voice each speaker has on `engine`, by name in small letters
 * (services/speakerVoice.ts autoCastPlan). A voice is of one language before
 * anything else, so one said for the dub language wins, then the newest.
 */
export const rememberedVoices = (items: MemoryItem[], about: MemoryAbout, engine: VoiceEngine = 'elevenlabs'): Record<string, string> =>
  Object.fromEntries(
    items
      .filter((it) => itemFits(it, about))
      .sort((a, b) => ofLanguage(a.scope) - ofLanguage(b.scope) || a.at - b.at)
      .flatMap(({ set }) => (set?.kind === 'voice' && engineOf(set.voiceId) === engine ? [[plainName(set.speaker) === 'sadhguru' ? 'sadhguru' : set.speaker.trim().toLowerCase(), set.voiceId]] : []))
  );

/* ----- Sadhguru's voice: the last one the user picked for him, one a dub language and engine ----- */

const isHisIn = (item: MemoryItem, language: string, engine: VoiceEngine) =>
  item.set?.kind === 'voice' && plainName(item.set.speaker) === 'sadhguru' && item.scope === `lang:${language}` && engineOf(item.set.voiceId) === engine;
/** The voice kept for Sadhguru in `language`, on or off, or null. */
export const keptForSadhguru = (items: MemoryItem[], language: string, engine: VoiceEngine): { id: string; name: string } | null => {
  const set = items.find((it) => isHisIn(it, language, engine))?.set;
  return set?.kind === 'voice' ? { id: set.voiceId, name: set.voice ?? '' } : null;
};
/** The memory with `voice` as Sadhguru's in `language`, in place of the one before; null takes that away. */
export const keepForSadhguru = (now: Memory, language: string, engine: VoiceEngine, voice: { id: string; name: string } | null, at = Date.now()): Memory => {
  const had = now.items.filter((it) => isHisIn(it, language, engine));
  if (!voice) return had.length ? { ...now, items: now.items.filter((it) => !had.includes(it)) } : now;
  if (had.length === 1 && had[0].on && had[0].set?.kind === 'voice' && had[0].set.voiceId === voice.id) return now;
  const item: MemoryItem = {
    id: crypto.randomUUID(),
    area: 'src',
    text: `Sadhguru speaks in the voice “${voice.name || 'you picked'}” in ${language}`,
    how: 'seen',
    seen: 'The one you last picked for him',
    scope: `lang:${language}`,
    on: true,
    at,
    set: { kind: 'voice', speaker: 'Sadhguru', voiceId: voice.id, ...(voice.name && { voice: voice.name }) },
  };
  return addItems(now, [item], had.map((it) => it.id));
};
/** What Story follows beside My style. */
export const rememberedStyle = (items: MemoryItem[], about: MemoryAbout): Style =>
  Object.fromEntries(inOrder(items.filter((it) => itemFits(it, about))).flatMap(({ set }) => (set?.kind === 'style' ? [[set.key, set.value]] : [])));

/* ---------- the memory, one for the whole page ---------- */

const EMPTY: Memory = { rev: 0, on: true, items: [], refused: [], log: [] };
let memory: Memory = EMPTY;
let loaded = false;
const listeners = new Set<() => void>();
const show = (next: Memory) => {
  memory = { ...next, items: next.items.map(cleanMemoryItem).filter((it): it is MemoryItem => it !== null) };
  loaded = true;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const memoryNow = () => memory;
export const memoryLoaded = () => loaded;
export const useMemory = () => useSyncExternalStore(subscribe, memoryNow);

export const loadMemory = async () => show(await apiGet<Memory>('/memory'));

let line: Promise<unknown> = Promise.resolve();
/** Makes one change of the memory and keeps it. Changed in another window meanwhile, it is made again on that. */
export const changeMemory = (change: (now: Memory) => Memory): Promise<void> => {
  const run = async () => {
    for (let tries = 0; ; tries++) {
      const next = change(memory);
      if (next === memory) return;
      try {
        show(await apiJson<Memory>('/memory', { method: 'PUT', body: { ...next, rev: memory.rev }, retry: false }));
        return;
      } catch (err) {
        if (tries >= 3 || (err as { code?: string })?.code !== 'memory_changed') throw err;
        await loadMemory();
      }
    }
  };
  const mine = line.then(run, run);
  line = mine.catch(() => {});
  return mine;
};

export const addItems = (now: Memory, fresh: MemoryItem[], replaces: string[] = []): Memory => ({ ...now, items: [...fresh, ...now.items.filter((it) => !replaces.includes(it.id) && !fresh.some((f) => f.id === it.id))] });

export interface ToldEntry { area: MemoryArea; text: string; scope: string; set?: MemorySet }
/** What was told, understood: an entry for each thing in it to say yes to, or a question. */
export interface Told {
  entries: ToldEntry[];
  replaces: string[];
  ask: string;
}
export const understand = async (
  body: { say: string; language: string; people: string[]; voices: { id: string; name: string }[]; exports: { id: string; name: string }[]; motions: { id: string; name: string }[]; now: { id: string; text: string; scope: string }[] },
  signal?: AbortSignal
): Promise<Told> => {
  const told = await apiJson<Told>('/memory/understand', { body, signal, retry: false });
  const known = { voices: new Map(body.voices.map((v) => [v.id, v.name])), motions: new Set(body.motions.map((m) => m.id)) };
  const entries = told.entries.flatMap((entry): ToldEntry[] => {
    if (!entry.set) return [entry];
    const set = cleanSet(entry.set, known);
    if (set) return [{ ...entry, set }];
    // A setting it got wrong is no setting: a wish in words where one can be, else nothing.
    const { set: _wrong, ...wish } = entry;
    return wish.area === 'tr' || wish.area === 'edit' ? [wish] : [];
  });
  const lost = told.entries.length > entries.length;
  return { entries, replaces: entries.length ? told.replaces : [], ask: told.ask || (lost ? 'Dhvani could not turn that into a setting it has. Say it another way.' : '') };
};

/**
 * Every request from here on is about this project (server/routes/memory.js
 * reads it), written in `style`: the id of an own style, or '' for one that
 * comes with the app.
 */
export const setMemoryProject = (about: Omit<MemoryAbout, 'language'> | null, style = '') =>
  setMemoryHeader(about ? encodeURIComponent(JSON.stringify({ people: about.people.slice(0, 12).map((p) => p.slice(0, 40)), reels: about.reels, off: about.off.slice(0, 60), style })) : '');

/* ---------- as a file, for the team ---------- */

const FILE_FORMAT = 'dhvani-memory';
export const memoryFile = (items: MemoryItem[], now = new Date()) => ({ name: `dhvani-memory-${now.toISOString().slice(0, 10)}.json`, text: JSON.stringify({ format: FILE_FORMAT, version: 1, items }, null, 1) });
/** A colleague's memory, to add beside one's own; what is here already in the same words is left out. */
export const readMemoryFile = (text: string, here: MemoryItem[], newId: () => string): MemoryItem[] => {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    data = null;
  }
  const raw = obj(data);
  if (raw.format !== FILE_FORMAT || !Array.isArray(raw.items)) throw new Error('This is not a Dhvani memory file.');
  const have = new Set(here.map((it) => `${it.scope}|${it.text}`));
  return raw.items.map(cleanMemoryItem).filter((it): it is MemoryItem => it !== null && !have.has(`${it.scope}|${it.text}`)).map((it) => ({ ...it, id: newId() }));
};

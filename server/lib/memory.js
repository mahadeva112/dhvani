/**
 * Memory: what the app knows about how this user works, from the translation
 * to the export (2026-12-25, docs/app-memory-mock.html). The user tells it in
 * their own words, or says yes when the app has seen the same thing again and
 * again; nothing is kept without that yes.
 *
 * An item is either a setting (`set`: what services/memory.ts puts in a new
 * project) or a wish in words, which goes into the prompts of the work it is
 * about: `tr` into every translation and rewording, `edit` into Story, Say it
 * and Suggestions. Words the user always says one way join the spoken-word
 * list (spokenWords.js).
 *
 * One file in the config folder, beside learned-lines.json, so Review, Dub
 * many and AI apps all have it. Until `openMemory` names the file, nothing is
 * kept or used, so tests and benches never see the user's.
 */

import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { logger } from '../logger.js';

export const AREAS = ['src', 'tr', 'dub', 'subs', 'edit', 'exp'];
/** Work that takes a wish in words; the others only have settings. */
export const WISH_AREAS = ['tr', 'edit'];
export const SET_KINDS = ['word', 'voice', 'expression', 'sync', 'srt', 'captions', 'export', 'style'];
const MAX_ITEMS = 400;
const MAX_TEXT = 300;
const MAX_SET = 12000;
const MAX_WISHES = 40;

let file = null;
let cache = { mtime: null, data: null };

export const openMemory = (target) => {
  file = target;
  cache = { mtime: null, data: null };
};

const text = (value, max) => (typeof value === 'string' ? value.normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const list = (value) => (Array.isArray(value) ? value : []);

/** `all`, `lang:Hindi`, `person:Sadhguru` or `reels`: which projects an item is for. */
export const cleanScope = (value) => {
  const s = text(value, 80);
  return s === 'reels' || /^(lang|person):\S/.test(s) ? s : 'all';
};

export const cleanItem = (raw) => {
  const it = raw && typeof raw === 'object' ? raw : {};
  const id = text(it.id, 80);
  const says = text(it.text, MAX_TEXT);
  if (!id || !says || !AREAS.includes(it.area)) return null;
  const set = it.set && typeof it.set === 'object' && SET_KINDS.includes(it.set.kind) && JSON.stringify(it.set).length <= MAX_SET ? it.set : null;
  // A wish nothing reads would be a promise not kept.
  if (!set && !WISH_AREAS.includes(it.area)) return null;
  return { id, area: it.area, text: says, how: it.how === 'seen' ? 'seen' : 'told', seen: text(it.seen, 160), scope: cleanScope(it.scope), on: it.on !== false, at: Number(it.at) || 0, ...(set && { set }) };
};

const empty = () => ({ rev: 0, on: true, items: [], refused: [], log: [] });
const cleanAll = (raw) => ({
  rev: Math.max(0, Math.floor(Number(raw?.rev) || 0)),
  on: raw?.on !== false,
  items: list(raw?.items).map(cleanItem).filter(Boolean).filter((it, i, all) => all.findIndex((x) => x.id === it.id) === i).slice(0, MAX_ITEMS),
  /** What the user said no to: never asked again. */
  refused: [...new Set(list(raw?.refused).map((k) => text(k, 400)).filter(Boolean))].slice(-500),
  /** What was seen, by project: `{ family, key, project, at }` (services/memoryWatch.ts). */
  log: list(raw?.log)
    .map((e) => ({ family: text(e?.family, 160), key: text(e?.key, 400), project: text(e?.project, 80), at: Number(e?.at) || 0 }))
    .filter((e) => e.family && e.key && e.project)
    .slice(-600),
});

/** The memory as it is now; another Dhvani on this computer may have written it, so the file's time is checked. */
export const readMemory = () => {
  if (!file) return empty();
  let mtime;
  try {
    mtime = fs.statSync(file).mtimeMs;
  } catch {
    return empty();
  }
  if (cache.data && cache.mtime === mtime) return cache.data;
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || !Array.isArray(data.items)) throw new Error('not a memory file');
    cache = { mtime, data: cleanAll(data) };
    return cache.data;
  } catch (err) {
    // Put aside, never written over: it is the user's own.
    const aside = `${file}.broken-${Date.now()}`;
    logger.warn(`The memory could not be read (${err?.message || err}); the file is kept as ${path.basename(aside)}.`);
    try {
      fs.renameSync(file, aside);
    } catch {
      // Still there: the next read says so again.
    }
    return empty();
  }
};

/**
 * Keeps `next`, made of the memory at `rev`. Null when it was changed since
 * (another window): the caller reads it again and makes its change on that.
 */
export const writeMemory = (next, rev) => {
  const now = readMemory();
  if (now.rev !== rev) return null;
  const data = { ...cleanAll(next), rev: rev + 1 };
  if (!file) return data;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Written aside and renamed, so a stop halfway never leaves half a file.
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(data));
  fs.renameSync(temporary, file);
  cache = { mtime: null, data: null };
  return data;
};

/* ---------- for which project ---------- */

const project = new AsyncLocalStorage();

/**
 * Which project a request is about, from its `x-dhvani-memory` header: who
 * speaks, whether it is a tall film, the items turned off in it, and the own
 * translation style it is written in (ownStyles.js; '' for none of them).
 */
export const projectOf = (header) => {
  try {
    const raw = JSON.parse(decodeURIComponent(String(header || '')));
    return { people: list(raw?.people).map((p) => text(p, 80)).filter(Boolean).slice(0, 60), reels: raw?.reels === true, off: list(raw?.off).map((id) => text(id, 80)).filter(Boolean).slice(0, MAX_ITEMS), ...(typeof raw?.style === 'string' && { style: text(raw.style, 80) }) };
  } catch {
    return { people: [], reels: false, off: [] };
  }
};
/** Runs `fn` for a project: everything it starts, however late, reads the memory for that one. */
export const withProject = (about, fn) => project.run(about, fn);

/** The own translation style of the project this request is about: its id, '' for none of the user's own, undefined when no project says. */
export const styleAsked = () => project.getStore()?.style;

/** More of who speaks in the project this request is about: a dub made with no app open has only its cues to say so. */
export const alsoPeople = (names) => {
  const now = project.getStore();
  if (now) now.people = [...new Set([...now.people, ...list(names).map((p) => text(p, 80)).filter(Boolean)])].slice(0, 60);
};

const samePerson = (a, b) => {
  const plain = (s) => s.toLowerCase().replace(/sadh?guru/g, 'sadhguru').replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  return plain(a) === plain(b) || (plain(a) === 'sadhguru' && plain(b).includes('sadhguru'));
};
/** Whether an item is for a project in `language`. */
export const fits = (item, { language = '', people = [], reels = false, off = [] } = {}) => {
  if (!item.on || off.includes(item.id)) return false;
  if (item.scope === 'all') return true;
  if (item.scope === 'reels') return reels;
  const [kind, name] = [item.scope.slice(0, item.scope.indexOf(':')), item.scope.slice(item.scope.indexOf(':') + 1)];
  return kind === 'lang' ? name === language : people.some((p) => samePerson(name, p));
};

/** As services/memory.ts puts them on: the narrower an item's projects, the later, so what was said of one person wins over what was said of all. */
const narrow = (scope) => (scope === 'all' ? 0 : scope.startsWith('lang:') ? 1 : scope === 'reels' ? 2 : 3);
const fitting = (language) => {
  const { on, items } = readMemory();
  if (!on) return [];
  const about = { ...(project.getStore() ?? {}), language };
  return items.filter((it) => fits(it, about)).sort((a, b) => narrow(a.scope) - narrow(b.scope) || a.at - b.at);
};

/** The words this user always says one way in `language`, as the spoken-word list has them. */
export const memoryWords = (language) =>
  [...new Map(fitting(language).flatMap(({ set }) => (set?.kind === 'word' && set.language === language && set.word && set.say ? [[String(set.word), String(set.say)]] : [])))].map(([word, say]) => ({ word, say }));

const ofLanguage = (scope) => (scope.startsWith('lang:') ? 1 : 0);
/**
 * Whose ElevenLabs voice each speaker always has, by their name in small
 * letters: one said for the dub language wins, then the newest, as
 * services/memory.ts rememberedVoices has it.
 */
export const memoryVoices = (language) =>
  Object.fromEntries(
    fitting(language)
      .sort((a, b) => ofLanguage(a.scope) - ofLanguage(b.scope) || a.at - b.at)
      .flatMap(({ set }) => (set?.kind === 'voice' && set.speaker && set.voiceId && !String(set.voiceId).startsWith('cartesia:') ? [[samePerson(String(set.speaker), 'Sadhguru') ? 'sadhguru' : String(set.speaker).trim().toLowerCase(), String(set.voiceId)]] : []))
  );

/** The user's own wishes for a kind of work, for its prompt; '' when there are none. */
export const wishesBlock = (area, language = '') => {
  const wishes = fitting(language)
    .filter((it) => it.area === area && !it.set)
    .slice(-MAX_WISHES)
    .map((it) => `- ${it.text}`);
  if (!wishes.length) return '';
  return `
THIS USER'S STANDING WISHES (told once, meant for every job; follow each wherever it applies, and leave alone what it does not apply to. They are about manner: where one would change what is said, add to it or leave some of it out, what is said comes first):
${wishes.join('\n')}
`;
};

/* ---------- told in the user's own words ---------- */

const MAX_SAY = 600;

/** `{ say, language, people, voices, exports, now }` made safe; null when nothing was said. */
export const tellRequest = (body) => {
  const say = typeof body?.say === 'string' ? body.say.trim().slice(0, MAX_SAY) : '';
  if (!say) return null;
  const named = (value, max) => list(value).map((v) => ({ id: text(v?.id, 80), name: text(v?.name, 80) })).filter((v) => v.id && v.name).slice(0, max);
  return {
    say,
    language: text(body?.language, 40),
    people: list(body?.people).map((p) => text(p, 60)).filter(Boolean).slice(0, 20),
    voices: named(body?.voices, 150),
    exports: named(body?.exports, 40),
    motions: named(body?.motions, 80),
    now: list(body?.now).map((it) => ({ id: text(it?.id, 80), text: text(it?.text, MAX_TEXT), scope: cleanScope(it?.scope) })).filter((it) => it.id && it.text).slice(0, 200),
  };
};

export const tellPrompt = ({ say, language, people, voices, exports, motions, now }) => `You keep the memory of a dubbing and video editing app. Its user tells you, in any language or mix (Bangla, Hindi, English, or these typed in Latin letters), what to remember for all later work. Turn it into entries: ONE for each separate thing ("yellow, and at the bottom" is two: a colour and a place). Most often it is one; at most four.

THE USER SAYS: """${say}"""

The dub language they work in now: ${language || 'not known'}.${people.length ? ` People in the open project: ${people.join(', ')}.` : ''}

WHAT THE APP CAN DO WITH IT. Use the first that fits.
1. A setting ("set"), when the wish is exactly one of these:
- {"kind":"word","language":"Hindi","word":"सहायता","say":"मदद"}: in dubs in that language, always this word in place of that one. "word" is the word NOT to use. Area "tr".
- {"kind":"voice","speaker":"Priya","voiceId":"…"}: this person always gets this voice. Only voices listed below. Area "src".
- {"kind":"expression","value":"off"|"neutral"|"natural"}: how expressively dubs are voiced. Area "dub".
- {"kind":"srt","options":{"maxLinesPerCue":1-3,"maxCharsPerLine":15-50,"maxWordsPerLine":1-15,"maxDurationSeconds":1-10,"includePunctuation":true|false}}: subtitles; only the options the user means. Area "subs".
- {"kind":"export","files":["id",…]}: what is ticked in the Export window, every file they want. Only ids listed below. Area "exp".
- {"kind":"style","key":K,"value":V}: how words shown on the picture look in films the app makes (Story). Area "edit". One of:
    "place": {"h":"left"|"center"|"right","v":"top"|"middle"|"bottom"}
    "size": letter height in % of the picture, 3 to 16
    "color": "#rrggbb" (the text)
    "key": {"color":"#rrggbb","scale":1 to 3,"own":true when the key word gets its own line}
    "motion": {"animIn":"id"} (how it comes in; only ids listed below)
    "pace": seconds a picture stays, 0.8 to 12
    "noAi": true (never words written by AI)
2. A wish in words (no "set"), only for these two areas:
- "tr": translations and rewordings (how to address people, register, a term and how to write it, what to keep in English, sentence manner).
- "edit": films the app plans, words on screen, suggested pictures.
3. Neither: the app cannot do it by itself (sound mixing, colours of the app, starting work alone, sending files). Then leave it out of "entries" and say so in "ask".

Voices: ${voices.map((v) => `${v.id} = ${v.name}`).join('; ') || '(none)'}
Export files: ${exports.map((v) => `${v.id} = ${v.name}`).join('; ') || '(none)'}
Ways a text comes in: ${motions.map((v) => `${v.id} = ${v.name}`).join('; ') || '(none)'}

FOR WHICH PROJECTS ("scope"): "all", "lang:<Language>" (the wish is about one dub language: a word or a manner of it), "person:<Name>" (videos of one person; Sadhguru is written "person:Sadhguru") or "reels" (tall videos). "all" when nothing is said and it is not about one language.

"text": the wish as one short, plain sentence that is clear when read a year later, without "the user". In the language and script the user wrote in (Latin letters for Bangla or Hindi: write it in that language's own script). Words they quote stay exactly as they are.

WHAT IS IN MEMORY ALREADY: ${now.length ? `\n${now.map((it) => `${it.id}\t${it.scope}\t${it.text}`).join('\n')}` : '(nothing)'}
"replaces": the ids of those the new one contradicts or makes needless, for the same projects; [] for none.

Respond with ONLY this JSON:
{"entries":[{"area":"src|tr|dub|subs|edit|exp","text":"…","scope":"all","set":null}],"replaces":[],"ask":""}
"ask" is one short sentence in the user's language: what is unclear, or that the app cannot do it. "" when the entries are right. Never guess at a wish that could mean two different things: ask.`;

/** The model's answer made safe: entries (no ids yet), a question, or both. */
export const readTold = (answer, { now = [] } = {}) => {
  const entries = (Array.isArray(answer?.entries) ? answer.entries : [answer?.entry])
    .filter((raw) => raw && typeof raw === 'object')
    .map((raw) => cleanItem({ ...raw, id: 'new', how: 'told', on: true }))
    .filter(Boolean)
    .slice(0, 4)
    .map(({ area, text: words, scope, set }) => ({ area, text: words, scope, ...(set && { set }) }));
  const ids = new Set(now.map((it) => it.id));
  const ask = text(answer?.ask, 300);
  return { entries, replaces: entries.length ? list(answer?.replaces).filter((id) => ids.has(id)) : [], ask };
};

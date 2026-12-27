/**
 * Formats: how a whole video is edited, kept under one name (2026-12-26,
 * services/formats.ts says what is in one and puts it on). This keeps the
 * file, beside memory.json, so the app and AI apps have the same ones, and
 * turns what the user says into a format's plain values.
 *
 * Until `openFormats` names the file nothing is kept, so tests never see the
 * user's.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { logger } from '../logger.js';

const MAX_FORMATS = 200;
/** One format, its logo's picture in it. */
const MAX_SIZE = 6_000_000;

let file = null;
let cache = { mtime: null, data: null };

export const openFormats = (target) => {
  file = target;
  cache = { mtime: null, data: null };
};

const text = (value, max) => (typeof value === 'string' ? value.normalize('NFC').trim().slice(0, max) : '');
const list = (value) => (Array.isArray(value) ? value : []);
const empty = () => ({ rev: 0, formats: [] });

/** Only what keeps the file whole: the page makes each format safe as it reads it (cleanFormat). */
const cleanOne = (raw) => {
  const id = text(raw?.id, 80);
  const name = text(raw?.name, 60);
  if (!id || !name || !raw.parts || typeof raw.parts !== 'object' || JSON.stringify(raw).length > MAX_SIZE) return null;
  return { id, name, from: text(raw.from, 20), source: text(raw.source, 200), at: Number(raw.at) || 0, uses: text(raw.uses, 300), parts: raw.parts, rules: text(raw.rules, 2000) };
};
const cleanAll = (raw) => ({
  rev: Math.max(0, Math.floor(Number(raw?.rev) || 0)),
  formats: list(raw?.formats).map(cleanOne).filter(Boolean).filter((f, i, all) => all.findIndex((x) => x.id === f.id) === i).slice(0, MAX_FORMATS),
});

/** The formats as they are now; another Dhvani on this computer may have written them, so the file's time is checked. */
export const readFormats = () => {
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
    if (!data || !Array.isArray(data.formats)) throw new Error('not a formats file');
    cache = { mtime, data: cleanAll(data) };
    return cache.data;
  } catch (err) {
    // Put aside, never written over: they are the user's own.
    const aside = `${file}.broken-${Date.now()}`;
    logger.warn(`The formats could not be read (${err?.message || err}); the file is kept as ${path.basename(aside)}.`);
    try {
      fs.renameSync(file, aside);
    } catch {
      // Still there: the next read says so again.
    }
    return empty();
  }
};

/* ---------- the end cards' files ---------- */

/** Beside formats.json, each named by what is in it: a card two formats have is kept once. */
const cardsFolder = () => path.join(path.dirname(file), 'format-cards');
const CARD_FILE = /^[0-9a-f]{40}\.(png|jpg|webp|mp4|mov|webm)$/;
export const cardPath = (id) => {
  if (!file || !CARD_FILE.test(id)) return null;
  const target = path.join(cardsFolder(), id);
  return fs.existsSync(target) ? target : null;
};
/** Keeps a card's picture or video; null when it is not a kind that can be one. */
export const keepCard = (name, data) => {
  const id = `${crypto.createHash('sha1').update(data).digest('hex')}${path.extname(String(name)).toLowerCase().replace('.jpeg', '.jpg').replace('.m4v', '.mp4')}`;
  if (!file || !data.length || !CARD_FILE.test(id)) return null;
  const target = path.join(cardsFolder(), id);
  if (fs.existsSync(target)) return id;
  fs.mkdirSync(cardsFolder(), { recursive: true });
  const temporary = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, data);
  fs.renameSync(temporary, target);
  return id;
};
const cardsOf = (data) => new Set(data.formats.map((f) => f.parts.card?.file).filter((id) => CARD_FILE.test(id ?? '')));

/** Keeps `next`, made of the formats at `rev`. Null when they were changed since: the caller reads them again and makes its change on those. */
export const writeFormats = (next, rev) => {
  const was = readFormats();
  if (was.rev !== rev) return null;
  const data = { ...cleanAll(next), rev: rev + 1 };
  if (!file) return data;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Written aside and renamed, so a stop halfway never leaves half a file.
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(data));
  fs.renameSync(temporary, file);
  cache = { mtime: null, data: null };
  // A card no format has any more goes; a video it was put on has its own copy.
  const used = cardsOf(data);
  for (const id of cardsOf(was)) if (!used.has(id)) fs.rmSync(path.join(cardsFolder(), id), { force: true });
  return data;
};

/* ---------- said in the user's own words ---------- */

/** `{ say, looks, now, names }` made safe; null when nothing was said. */
export const sayRequest = (body) => {
  const say = text(body?.say, 1500);
  if (!say) return null;
  const now = body?.now && typeof body.now === 'object' ? JSON.stringify(body.now).slice(0, 4000) : '';
  return {
    say,
    now,
    looks: list(body?.looks).map((l) => ({ id: text(l?.id, 40), label: text(l?.label, 60) })).filter((l) => l.id).slice(0, 40),
    names: list(body?.names).map((n) => text(n, 60)).filter(Boolean).slice(0, 60),
  };
};

export const sayPrompt = ({ say, now, looks, names }) => `A video editing app keeps "formats": how a whole video is edited, saved under one name and put on other videos later. Its user describes one, in any language or mix (Bangla, Hindi, English, or these typed in Latin letters). Turn what they say into the values below.

THE USER SAYS: """${say}"""
${now ? `\nThey are CHANGING this format. Give only what changes; null takes a part out:\n${now}\n` : ''}
"spec" holds only what the user said. Leave out every key they said nothing about: a video keeps its own there. Never fill in what would look nice.
- "captions": {
    "place": "bottom"|"middle"|"top",
    "color": "#rrggbb" (the letters),
    "keyWord": "longest"|"last"|"numbers" (one word of each caption in another colour), "said" (the word being said lights up) or "off",
    "keyColor": "#rrggbb" (that word's colour),
    "weight": "regular"|"bold"|"black",
    "size": letter height in % of the picture, 2 to 15 (about 5 is usual; big 7, very big 9),
    "font": a font's name, only when they name one for every language,
    "capitals": true (all in capital letters) or false,
    "behind": "none"|"box"|"strip",
    "comesIn": "none"|"fade"|"pop"|"slide"|"words" (a word at a time),
    "words": most words in a line, 1 to 15,
    "lines": lines at once, 1 to 3
  }
- "title": {"seconds": how long, "color": "#rrggbb", "size": % of the picture, "place": "top"|"middle"|"bottom"}: a title at the start. Its words are asked for with each video.
- "fonts": {"Hindi": "Vesper Libre", "Gujarati": {"title": "Rasa"}}: a font they name for a language (its English name), for the title and captions together or one of them; null puts a language back to the best font for it. Leave out languages they did not name: each gets a good font by itself.
- "fit": true: letter sizes and words a line suited to each language, only when they ask for that.
- "logo": {"seconds": how long at the end, "where": "end"|"all", "size": "small"|"medium"|"large"|"full" (fills the picture), "place": "center"|"topRight"|"topLeft"|"bottomRight"|"bottomLeft"}
- "fade": {"height": "low"|"medium"|"high", "strength": "soft"|"medium"|"dark"}: the picture going to black at the bottom, behind the captions. {} when they only say there is one.
- "card": {"seconds": how long}: an end card, a picture or video on its own after the video ("end screen", "outro"). {} when they give no time. A small logo at the end is "logo", not this.
- "zoomCutEvery": seconds between small jumps nearer and back, 1 to 30 ("a cut every 5 seconds")
- "look": the picture's colour, one of: ${looks.map((l) => `"${l.id}" (${l.label})`).join(', ') || '(none)'}
- "lookStrength": 0 to 1
- "musicDb": how loud the music is: soft -20, medium -14, loud -8, or the dB they say

Plain colours: white #ffffff, yellow #fde047, amber #fcd34d, orange #fb923c, red #ef4444, green #4ade80, blue #38bdf8, black #111111.

"rules": whatever else they said about how such videos are edited and none of the values can hold, as short plain sentences in the language they wrote in, one a line. "" when there is nothing. Do not repeat there what is in "spec" or "uses".
"uses": which videos the format is for, when they say so ("for question and answer reels", "সৎসঙ্গের রিলের জন্য"), short, in their own words; "" when they do not. It is never how the video is edited.
"name": the name they gave it, exactly; "" when they gave none.${names.length ? ` Names in use: ${names.join(', ')}.` : ''}
"ask": one short question in the user's language, only when something they said could mean two different things; else "".

Respond with ONLY this JSON:
{"name":"","spec":{},"rules":"","uses":"","ask":""}`;

/** The model's answer made safe; the page turns `spec` into a format's parts (partsOfSpec). */
export const readSaid = (answer) => ({
  name: text(answer?.name, 60),
  spec: answer?.spec && typeof answer.spec === 'object' && !Array.isArray(answer.spec) ? answer.spec : {},
  rules: Array.isArray(answer?.rules) ? text(answer.rules.filter((r) => typeof r === 'string').join('\n'), 2000) : text(answer?.rules, 2000),
  uses: text(answer?.uses, 300),
  ask: text(answer?.ask, 300),
});

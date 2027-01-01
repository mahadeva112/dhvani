/**
 * Sample scripts (2026-12-30, docs/sample-script-mocks.html, Mock A): a script
 * the user likes, in the dub language, for a translation to be written like.
 * It gives the words, the shape of the sentences and the punctuation, never
 * what is said.
 *
 * Several are kept for each language and one of them is in use, or none. All
 * of it is one file in the config folder, beside learned-lines.json, so
 * Review, Dub many and AI apps write alike. An own translation style
 * (ownStyles.js) keeps its sample here too, under its id in place of the
 * language's name: wherever a function takes a `book`, it is either. Until
 * `openSampleScripts` names
 * the file, nothing is kept or used, so tests and benches never see the
 * user's.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ApiError } from '../errors.js';
import { logger } from '../logger.js';
import { bookFor, styleKey, styleSays } from './ownStyles.js';
import { ownScriptShare } from './scriptLetters.js';

/** Samples kept per language. */
export const MAX_SAMPLES = 50;
/** The longest script kept: some hours of talk. */
export const MAX_SAMPLE_CHARS = 300_000;
const MAX_NAME = 60;
/** How much of a sample a writing prompt is shown, and in how many stretches of it. */
export const SHOWN_CHARS = 3000;
const STRETCHES = 3;

let file = null;
let cache = { mtime: null, data: null };

const empty = () => ({ version: 1, languages: {} });
const languageKey = (language) => String(language || '').trim();

/** Names the file the samples are kept in; `null` turns them off. */
export const openSampleScripts = (target) => {
  file = target;
  cache = { mtime: null, data: null };
};

/** The file as it is now. Another Dhvani on this computer may have written it, so its time is checked. */
const read = () => {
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
    if (!data || typeof data.languages !== 'object' || !data.languages) throw new Error('not a sample-scripts file');
    cache = { mtime, data };
    return data;
  } catch (err) {
    // Put aside, never written over: it is the user's own.
    const aside = `${file}.broken-${Date.now()}`;
    logger.warn(`The sample scripts could not be read (${err?.message || err}); the file is kept as ${path.basename(aside)}.`);
    try {
      fs.renameSync(file, aside);
    } catch {
      // Still there: the next read says so again.
    }
    return empty();
  }
};

const clean = (entry = {}) => {
  const samples = Array.isArray(entry.samples) ? entry.samples.filter((s) => s && typeof s.id === 'string' && typeof s.name === 'string' && typeof s.text === 'string') : [];
  return { samples, chosen: samples.some((s) => s.id === entry.chosen) ? entry.chosen : null };
};

const change = (language, edit) => {
  const data = structuredClone(read());
  const key = languageKey(language);
  data.languages[key] = edit(clean(data.languages[key]));
  put(data);
};

/** Written aside and renamed, so a stop halfway never leaves half a file. */
const put = (data) => {
  if (!file) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(data));
  fs.renameSync(temporary, file);
  cache = { mtime: null, data: null };
};

/** `{ language, chosen, samples }` for the window and the Translate card: newest first, `chosen` the id in use or null. */
export const samplesFor = (language) => {
  const { samples, chosen } = clean(read().languages[languageKey(language)]);
  return { language: languageKey(language), chosen, samples: [...samples].reverse() };
};

/** A script as it is kept: its words and marks, without the [tags] and pause marks of a dub, which are not a way of writing. */
const tidy = (text) =>
  String(text ?? '')
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/\[[^\]\n]*\]|‖/gu, ' ')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** Keeps a script as a sample and puts it in use. The same script again is only put in use. */
export const addSample = (language, { name = '', text = '', now = Date.now(), book = language } = {}) => {
  const script = tidy(text);
  const refuse = (message, code) => {
    throw new ApiError(message, { status: 400, code });
  };
  if (!/\p{L}/u.test(script)) refuse('There is no text in this sample.', 'empty_sample');
  if (script.length > MAX_SAMPLE_CHARS) refuse('This script is too long for a sample. A few pages of it are enough.', 'sample_too_long');
  if (ownScriptShare(script, language) < 0.5) refuse(`This is not written in ${languageKey(language)}. A sample has to be in the language you dub into.`, 'sample_wrong_language');
  const { samples } = clean(read().languages[languageKey(book)]);
  const same = samples.find((s) => s.text === script);
  if (!same && samples.length >= MAX_SAMPLES) refuse(`${MAX_SAMPLES} samples are kept already. Delete one first.`, 'too_many_samples');
  const id = same?.id ?? crypto.randomUUID();
  const called = String(name).replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) || script.split(/\s+/).slice(0, 4).join(' ').slice(0, MAX_NAME);
  change(book, (entry) => ({ samples: same ? entry.samples : [...entry.samples, { id, name: called, text: script, at: now }], chosen: id }));
  return id;
};

/** Puts a sample in use for a language; null for none. False when it is not kept any more. */
export const chooseSample = (language, id) => {
  if (id !== null && !clean(read().languages[languageKey(language)]).samples.some((s) => s.id === id)) return false;
  change(language, (entry) => ({ ...entry, chosen: id }));
  return true;
};

/** Takes a sample out; the one in use leaves none in use. */
export const removeSample = (language, id) =>
  change(language, (entry) => ({ samples: entry.samples.filter((s) => s.id !== id), chosen: entry.chosen === id ? null : entry.chosen }));

/** The sample a book has in use, or null. */
export const sampleOf = (book) => {
  const { samples, chosen } = clean(read().languages[languageKey(book)]);
  return samples.find((s) => s.id === chosen) ?? null;
};
const inUse = (language) => sampleOf(bookFor(language));

/** Every sample of a book and the one in use, and a book put back as it was. */
export const readSamples = (book) => clean(read().languages[languageKey(book)]);
export const writeSamples = (book, entry) =>
  change(book, () => {
    const { samples, chosen } = clean(entry ?? {});
    return { samples: samples.slice(-MAX_SAMPLES).map(({ id, name, text, at }) => ({ id, name: name.slice(0, MAX_NAME), text: text.slice(0, MAX_SAMPLE_CHARS), at: Number(at) || Date.now() })), chosen };
  });

/** Takes a book out whole, with every sample in it. */
export const removeSamples = (book) => {
  const data = read();
  if (!(languageKey(book) in data.languages)) return;
  const { [languageKey(book)]: _out, ...languages } = data.languages;
  put({ ...data, languages });
};

/** The own style and the sample in use, by id, or null: a translation made with others is not carried on from. */
export const sampleKey = (language) => [styleKey(language), inUse(language)?.id].filter(Boolean).join(' ') || null;

/** Whether the sample in use, or a rule of the own style, says `word`: the user writes it themselves, so it is no word to avoid. */
export const sampleSays = (language) => {
  const text = [inUse(language)?.text, styleSays(language)].filter(Boolean).join('\n');
  if (!text) return () => false;
  const words = new Set(text.split(/[^\p{L}\p{M}\p{N}\u200C\u200D]+/u));
  return (word) => words.has(String(word).normalize('NFC'));
};

/**
 * What a prompt is shown of a script: all of a short one, else stretches of
 * whole sentences from its start, middle and end. Always the same ones, so
 * every part of a talk is written like the others.
 */
export const shownPart = (text, room = SHOWN_CHARS) => {
  if (text.length <= room) return [text];
  const sentences = text.match(/[^.!?।॥…\n]+(?:[.!?।॥…]+["”’')]*|\n+|$)/gu)?.map((s) => s.trim()).filter(Boolean) ?? [];
  const each = Math.floor(room / STRETCHES);
  const starts = [];
  let at = 0;
  for (const sentence of sentences) {
    starts.push(at);
    at += sentence.length + 1;
  }
  const out = [];
  let next = 0;
  for (let part = 0; part < STRETCHES; part += 1) {
    // The last stretch ends where the script does.
    const from = Math.max(next, starts.findIndex((s) => s >= (part * (at - each)) / (STRETCHES - 1)));
    let taken = '';
    let i = from;
    while (i < sentences.length && taken.length + sentences[i].length + 1 <= each) {
      taken += `${taken ? ' ' : ''}${sentences[i]}`;
      i += 1;
    }
    // One sentence longer than the room (a script with no full stops): the start of it, to a whole word.
    if (!taken && i < sentences.length) {
      taken = sentences[i].slice(0, each).replace(/\s+\S*$/u, '');
      i += 1;
    }
    if (taken) out.push(taken);
    next = i;
  }
  return out;
};

/** The block a writing prompt gets, or '' when no sample is in use. */
export const sampleBlock = (language) => {
  const sample = inUse(language);
  if (!sample) return '';
  const name = languageKey(language);
  return `
SAMPLE OF THE ${name.toUpperCase()} THIS USER WANTS (parts of another script, JSON)
Write the way this script is written: the kind of words it picks, how it builds and joins its sentences, how short they are, how it speaks to the listener, its commas and full stops. It is about something else: never take a sentence, a fact, a name or an example from it, and never add a filler or a pause because it has one. What is said, and where the voice stops, come only from the text you translate. Where the sample and the style above differ in manner, follow the sample; the meaning and every other rule stay as they are.
${JSON.stringify(shownPart(sample.text))}
`;
};

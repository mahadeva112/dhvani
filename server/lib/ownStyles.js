/**
 * The user's own translation styles (2027-01-01, docs/own-style-mock.html): a
 * way of writing under a name, in one dub language. "Sadhguru talks" and
 * "Sadhguru 360 narration" are two, so the words of one never come into the
 * other.
 *
 * A style is its rules, read from the user's corrections (styleRules.js) or
 * written by hand, and three things kept where they always were, under the
 * style's id in place of the language's name: its sample (sampleScripts.js),
 * its sentences and its words (learnedLines.js). `bookFor` says which of the
 * two a translation reads. The language's own sample and sentences stay as
 * they are, for the styles that come with the app.
 *
 * A project says which style it is written in (the `x-dhvani-memory` header,
 * memory.js). Work with no project open, such as Dub many, takes the one last
 * put in use for the language. Until `openOwnStyles` names the file, there are
 * none, so tests and benches never see the user's.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ApiError } from '../errors.js';
import { logger } from '../logger.js';
import { styleAsked } from './memory.js';

export const OWN_STYLE_PREFIX = 'own_';
export const MAX_STYLES = 40;
export const MAX_RULES = 30;
const MAX_NAME = 60;
const MAX_TITLE = 90;
const MAX_SAY = 600;
const MAX_EXAMPLE = 420;
/** Instructions written by hand in place of the rules. */
export const MAX_STYLE_TEXT = 20_000;
/** Refuses a longer text, rather than cutting it where nobody sees. */
export const checkStyleText = (text) => {
  if (typeof text === 'string' && text.length > MAX_STYLE_TEXT) throw new ApiError(`These instructions are too long: ${MAX_STYLE_TEXT.toLocaleString('en')} letters is the most.`, { status: 400, code: 'style_too_long' });
  return text;
};

let file = null;
let cache = { mtime: null, data: null };

const empty = () => ({ version: 1, languages: {} });
const languageKey = (language) => String(language || '').trim();
const words = (value, max) => (typeof value === 'string' ? value.normalize('NFC').replace(/\s+/gu, ' ').trim().slice(0, max).trim() : '');

export const isStyleId = (id) => typeof id === 'string' && /^own_[\w-]{4,60}$/.test(id);

/** Names the file the styles are kept in; `null` turns them off. */
export const openOwnStyles = (target) => {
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
    if (!data || typeof data.languages !== 'object' || !data.languages) throw new Error('not an own-styles file');
    cache = { mtime, data };
    return data;
  } catch (err) {
    // Put aside, never written over: it is the user's own.
    const aside = `${file}.broken-${Date.now()}`;
    logger.warn(`The translation styles could not be read (${err?.message || err}); the file is kept as ${path.basename(aside)}.`);
    try {
      fs.renameSync(file, aside);
    } catch {
      // Still there: the next read says so again.
    }
    return empty();
  }
};

/** A rule as it is kept: what it is called, what it asks, and a line before and after. Null without words of its own. */
export const cleanRule = (raw) => {
  const rule = raw && typeof raw === 'object' ? raw : {};
  const title = words(rule.title, MAX_TITLE);
  const say = words(rule.say, MAX_SAY);
  if (!title && !say) return null;
  const [english, was, now] = ['english', 'was', 'now'].map((field) => words(rule[field], MAX_EXAMPLE));
  return {
    id: words(rule.id, 60) || crypto.randomUUID(),
    title: title || say.slice(0, MAX_TITLE),
    ...(say && { say }),
    ...(english && { english }),
    ...(was && now && { was }),
    ...(now && { now }),
    on: rule.on !== false,
    // Written or changed by the user: reading the rules again never replaces it.
    ...(rule.mine === true && { mine: true }),
  };
};
export const cleanRules = (list) => {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map(cleanRule).filter((rule) => rule && !seen.has(rule.id) && seen.add(rule.id)).slice(0, MAX_RULES);
};

const cleanStyle = (raw) => {
  if (!raw || typeof raw !== 'object' || !isStyleId(raw.id)) return null;
  const text = typeof raw.text === 'string' && raw.text.trim() ? raw.text.slice(0, MAX_STYLE_TEXT) : null;
  return { id: raw.id, name: words(raw.name, MAX_NAME) || 'My style', from: words(raw.from, 160), rules: cleanRules(raw.rules), text, at: Number(raw.at) || 0, read: Math.max(0, Math.floor(Number(raw.read) || 0)) };
};
const clean = (entry = {}) => {
  const styles = (Array.isArray(entry.styles) ? entry.styles : []).map(cleanStyle).filter(Boolean);
  return { styles, chosen: styles.some((s) => s.id === entry.chosen) ? entry.chosen : null };
};
const ofLanguage = (language) => clean(read().languages[languageKey(language)]);

const change = (language, edit) => {
  if (!file) return;
  const data = structuredClone(read());
  const key = languageKey(language);
  data.languages[key] = edit(clean(data.languages[key]));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Written aside and renamed, so a stop halfway never leaves half a file.
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(data));
  fs.renameSync(temporary, file);
  cache = { mtime: null, data: null };
};

/** `{ chosen, styles }` of a language, the newest first. */
export const stylesFor = (language) => {
  const { styles, chosen } = ofLanguage(language);
  return { chosen, styles: [...styles].reverse() };
};
export const styleById = (language, id) => ofLanguage(language).styles.find((s) => s.id === id) ?? null;

const sameName = (a, b) => a.toLocaleLowerCase() === b.toLocaleLowerCase();
/** `name`, or "name 2" when a style of the language has it already. */
const freeName = (styles, name, but = null) => {
  const taken = (n) => styles.some((s) => s.id !== but && sameName(s.name, n));
  if (!taken(name)) return name;
  let i = 2;
  while (taken(`${name.slice(0, MAX_NAME - 4)} ${i}`)) i += 1;
  return `${name.slice(0, MAX_NAME - 4)} ${i}`;
};

/** Keeps a new style and answers its id. `id` is given back when one taken out is put back. */
export const addStyle = (language, { id = null, name = '', from = '', rules = [], text = null, read: readAt = 0, now = Date.now() } = {}) => {
  const { styles } = ofLanguage(language);
  if (styles.length >= MAX_STYLES) throw new ApiError(`${MAX_STYLES} styles are kept already. Delete one first.`, { status: 400, code: 'too_many_styles' });
  const own = isStyleId(id) && !styles.some((s) => s.id === id) ? id : `${OWN_STYLE_PREFIX}${crypto.randomUUID()}`;
  const style = cleanStyle({ id: own, name: freeName(styles, words(name, MAX_NAME) || 'My style'), from, rules, text, at: now, read: readAt });
  change(language, (entry) => ({ ...entry, styles: [...entry.styles, style] }));
  return own;
};

/** Changes a style's name, rules or text; what is not given stays. Null when it is not there. */
export const changeStyle = (language, id, { name, rules, text, from, read: readAt } = {}) => {
  const { styles } = ofLanguage(language);
  const old = styles.find((s) => s.id === id);
  if (!old) return null;
  const next = cleanStyle({
    ...old,
    ...(words(name, MAX_NAME) && { name: freeName(styles, words(name, MAX_NAME), id) }),
    ...(Array.isArray(rules) && { rules }),
    ...(text !== undefined && { text }),
    ...(typeof from === 'string' && { from }),
    ...(readAt !== undefined && { read: readAt }),
  });
  change(language, (entry) => ({ ...entry, styles: entry.styles.map((s) => (s.id === id ? next : s)) }));
  return next;
};

export const removeStyle = (language, id) =>
  change(language, (entry) => ({ styles: entry.styles.filter((s) => s.id !== id), chosen: entry.chosen === id ? null : entry.chosen }));

/** The style work with no project open is written in from now on; null for none of the user's own. */
export const chooseStyle = (language, id) => {
  if (id !== null && !styleById(language, id)) return false;
  if (ofLanguage(language).chosen !== id) change(language, (entry) => ({ ...entry, chosen: id }));
  return true;
};

/* ---------- at work ---------- */

/** The own style a translation into `language` is written in, or null. */
export const styleInUse = (language) => {
  if (!file) return null;
  const { styles, chosen } = ofLanguage(language);
  const asked = styleAsked();
  return styles.find((s) => s.id === (asked ?? chosen)) ?? null;
};

/** Where its sample, sentences and words are kept: the style's id, or the language's name for a style that came with the app. */
export const bookFor = (language) => styleInUse(language)?.id ?? languageKey(language);

const example = ({ english, was, now }) => {
  if (!now) return '';
  return `\n   ${english ? `"${english}": ` : ''}${was ? `not "${was}", but ` : ''}"${now}"`;
};
export const rulesText = (rules) =>
  rules
    .filter((rule) => rule.on)
    .map((rule, i) => `${i + 1}. ${rule.title}${rule.say && rule.say !== rule.title ? `: ${rule.say}` : ''}${example(rule)}`)
    .join('\n');

/**
 * A style as the writer reads it. The part above the rules says only what
 * holds for every style (the meaning first, nothing lost), so nothing in it
 * pulls against a rule of the user's.
 */
export const composeStyle = (language, { rules }) => {
  const said = rulesText(rules);
  return `ROLE: You write the ${languageKey(language)} dubbing script for this video. A voice artist speaks each line over the original, so it must sound like the speaker talking in ${languageKey(language)}, never like a translated text.

WHAT COMES FIRST: the meaning, exactly. Every idea, example, condition, comparison, number and name stays, and so does the exact certainty: "may", "some", "all" and "not" are never lost or added. Meaning never gives way to time.
Say each whole thought the way a native speaker says it aloud, in the language's own word order, never in the English one. Keep the order of the thoughts, the speaker's deliberate repetition, and the setup and landing of a joke. The listener and each person spoken of keep one respect form throughout.${said ? `

THIS USER'S OWN RULES (read from the scripts they corrected; where a rule and your own habit differ, the rule wins; an example shows the manner, never words to put in):
${said}` : ''}`;
};

/**
 * The instructions of a translation into `language`: the own style's, with
 * what was asked for on top of it (`customPrompt`; the page sends nothing else
 * beside an own style), or `customPrompt` alone as it came.
 */
export const styleFor = (language, customPrompt = '') => {
  const style = styleInUse(language);
  if (!style) return customPrompt;
  const text = style.text ?? composeStyle(language, style);
  return String(customPrompt).trim() ? `${text}\n\nASKED FOR THIS JOB AS WELL:\n${String(customPrompt).trim()}` : text;
};

/** The same for 3-Step Script and for rewording a line in Review, whose own prompts say the rest: the rules alone, or ''. */
export const styleBlock = (language) => {
  const style = styleInUse(language);
  const said = style && (style.text?.trim() || rulesText(style.rules));
  return said ? `\nTHIS USER'S OWN STYLE (where it and the other instructions differ in manner, follow it; the meaning, the length asked for and the form of the answer stay as asked):\n${said}\n` : '';
};

/** Names the style and its words, so a translation made with another is never carried on from; null without one. */
export const styleKey = (language) => {
  const style = styleInUse(language);
  return style ? `${style.id}.${crypto.createHash('sha1').update(style.text ?? rulesText(style.rules)).digest('hex').slice(0, 10)}` : null;
};

/** What the rules in use show as right: none of these is a word to avoid. */
export const styleSays = (language) => {
  const style = styleInUse(language);
  return style ? [style.text ?? '', ...style.rules.filter((r) => r.on && !style.text).map((r) => r.now ?? '')].join('\n') : '';
};

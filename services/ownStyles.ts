/**
 * The user's own translation styles: a way of writing under a name, in one
 * dub language, with its rules, a sample, sentences and words of its own. The
 * backend keeps them (server/lib/ownStyles.js). A project is written in one
 * when its `promptPresetId` is the style's id; every request then says so
 * (setMemoryProject), and the backend writes with it. Only readStyleRules
 * uses the translation engine; the other calls cost nothing.
 */
import { apiGet, apiJson, type RequestOptions } from './apiClient.ts';
import type { LearnedPair, LearnedWord } from './learnedLines.ts';
import type { scriptToTeach } from './learnedLines.ts';

export const OWN_STYLE_PREFIX = 'own_';
export const isOwnStyle = (id: string | null | undefined): id is string => Boolean(id?.startsWith(OWN_STYLE_PREFIX));

export interface StyleRule {
  id: string;
  title: string;
  /** What it asks of the translator, in a sentence or two. */
  say?: string;
  /** One of the user's own lines that shows it: the original, the first wording, and theirs. */
  english?: string;
  was?: string;
  now?: string;
  on: boolean;
  /** Written or changed by the user: reading the rules again leaves it. */
  mine?: boolean;
}

/** What is kept in a style, or for a language in the styles that come with the app. */
export interface StyleCounts {
  /** Whether its sentences are used. */
  on: boolean;
  sentences: number;
  words: number;
  /** The name of its sample script. */
  sample: string | null;
  /** Words the user keeps changing, offered and not answered yet. */
  waiting?: number;
}

export interface OwnStyle extends StyleCounts {
  id: string;
  name: string;
  /** The scripts it was made from, in words. */
  from: string;
  rules: StyleRule[];
  /** Instructions written by hand in place of the rules, or null. */
  text: string | null;
  /** The instructions the rules make. */
  composed: string;
  at: number;
  /** How many of its sentences the user changed, and how many there were when the rules were last read. */
  corrected: number;
  read: number;
}

export interface OwnStyles {
  language: string;
  /** The one work with no project open (Dub many, AI apps) is written in, or null. */
  chosen: string | null;
  styles: OwnStyle[];
  common: StyleCounts & { projects: { project: string; sentences: number }[] };
}

/** A style with everything in it, as it is shared, or put back after it was taken out. */
export interface WholeStyle {
  language: string;
  name: string;
  from?: string;
  rules: StyleRule[];
  text: string | null;
  sentences: Omit<LearnedPair, 'id'>[];
  words: LearnedWord[];
  off?: boolean;
  sample: { name: string; text: string } | null;
  /** Only of a style just taken out: what puts it back as it was. */
  id?: string;
  chosen?: boolean;
  samples?: { samples: { id: string; name: string; text: string }[]; chosen: string | null };
  refused?: string[];
}
/** The longest text the backend keeps in place of a style's rules. */
export const MAX_STYLE_TEXT = 20_000;

/* ---------- names, for a page that cannot wait ---------- */

const NAMES_KEY = 'dhvani_own_style_names';
export const STYLES_CHANGED_EVENT = 'dhvani:own-styles-changed';
type Names = Record<string, { name: string; language: string }>;
let names: Names | null = null;
const readNames = (): Names => {
  if (names) return names;
  try {
    const kept = JSON.parse(localStorage.getItem(NAMES_KEY) || '{}');
    names = kept && typeof kept === 'object' ? (kept as Names) : {};
  } catch {
    names = {};
  }
  return names;
};
const keep = <T extends OwnStyles>(answer: T): T => {
  const before = readNames();
  const next: Names = Object.fromEntries(Object.entries(before).filter(([, style]) => style?.language !== answer.language));
  for (const { id, name } of answer.styles) next[id] = { name, language: answer.language };
  const changed = JSON.stringify(before) !== JSON.stringify(next);
  names = next;
  if (changed) {
    try {
      localStorage.setItem(NAMES_KEY, JSON.stringify(next));
    } catch {
      // Only the names shown before the backend answers.
    }
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(STYLES_CHANGED_EVENT, { detail: answer }));
  return answer;
};
/** The name of an own style, when it is one of `language` (any, when left out); null for another language's, and one that is gone. */
export const ownStyleName = (id: string | null | undefined, language?: string): string | null => {
  const style = isOwnStyle(id) ? readNames()[id] : null;
  return style && (!language || style.language === language) ? style.name : null;
};
/** Where the sentences, words and sample of a project are kept: its own style, or its dub language. */
export const bookOf = (styleId: string | null | undefined, language: string): string => (ownStyleName(styleId, language) ? styleId! : language);

/* ---------- calls ---------- */

const at = (path = '') => `/translation/styles${path}`;
export const fetchStyles = (language: string, options: RequestOptions = {}) => apiGet<OwnStyles>(`${at()}?language=${encodeURIComponent(language)}`, options).then(keep);

export interface StyleScript extends ReturnType<typeof scriptToTeach> {
  project: string;
}
/** A new style from scripts, and from projects the language learned from before (`learned`). Its rules are read after, by readStyleRules. */
export const makeStyle = (body: { language: string; name: string; scripts: StyleScript[]; learned: string[]; sample: { name: string; text: string } | null }) =>
  apiJson<OwnStyles & { made: string }>(at('/make'), { body }).then(keep);
export const readStyleRules = (language: string, id: string, signal?: AbortSignal) =>
  apiJson<OwnStyles & { found: number }>(at('/rules'), { body: { language, id }, signal, retry: false }).then(keep);
export const changeStyle = (language: string, id: string, change: { name?: string; rules?: StyleRule[]; text?: string | null }) =>
  apiJson<OwnStyles>(at('/change'), { body: { language, id, ...change } }).then(keep);
/** The style that work with no project open is written in; null for one that comes with the app. */
export const chooseStyle = (language: string, id: string | null) => apiJson<OwnStyles>(at('/use'), { body: { language, id } }).then(keep);
export const removeStyle = (language: string, id: string) => apiJson<OwnStyles & { removed: WholeStyle }>(at('/remove'), { body: { language, id } }).then(keep);
export const addWholeStyle = (style: WholeStyle) => apiJson<OwnStyles & { made: string }>(at('/add'), { body: { style } }).then(keep);
export const fetchWholeStyle = (language: string, id: string) => apiGet<WholeStyle>(`${at('/whole')}?language=${encodeURIComponent(language)}&id=${encodeURIComponent(id)}`);

/* ---------- as a file, for the team ---------- */

/** A style as a preset file (services/presetShare.ts opens it too). */
export const styleFile = (style: WholeStyle, now = new Date()) => ({
  name: `${style.name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'style'} - ${style.language}.dhvanipreset`,
  text: JSON.stringify({ format: 'dhvani-presets', version: 1, exportedAt: now.toISOString(), presets: { ownStyles: [style] } }, null, 1),
});
/** The styles in a preset file; none when it has none or is no such file. */
export const stylesInFile = (text: string): WholeStyle[] => {
  try {
    const list = JSON.parse(text.replace(/^\uFEFF/, ''))?.presets?.ownStyles;
    return (Array.isArray(list) ? list : [])
      .filter((s) => s && typeof s.language === 'string' && s.language.trim() && typeof s.name === 'string' && s.name.trim())
      .map(({ id: _id, chosen: _chosen, samples: _samples, refused: _refused, ...style }) => style as WholeStyle);
  } catch {
    return [];
  }
};

/* ---------- the window ---------- */

export type StyleTab = 'rules' | 'sample' | 'lines' | 'words';
const OPEN_STYLE_EVENT = 'dhvani:open-translation-style';
/** Opens the Translation style window, on one of its tabs. */
export const openStyleWindow = (tab: StyleTab = 'rules') => window.dispatchEvent(new CustomEvent(OPEN_STYLE_EVENT, { detail: tab }));
export const onOpenStyleWindow = (open: (tab: StyleTab) => void) => {
  const heard = (e: Event) => open((e as CustomEvent<StyleTab>).detail ?? 'rules');
  window.addEventListener(OPEN_STYLE_EVENT, heard);
  return () => window.removeEventListener(OPEN_STYLE_EVENT, heard);
};

const many = (n: number, one: string) => `${n.toLocaleString('en')} ${one}${n === 1 ? '' : 's'}`;
/** What is in a style, in a line: "6 rules, a sample, 49 sentences". */
export const styleLine = (style: StyleCounts & { rules?: StyleRule[]; text?: string | null }): string => {
  const rules = style.rules?.filter((r) => r.on).length ?? 0;
  const parts = [
    style.waiting ? `${many(style.waiting, 'word')} to answer` : '',
    style.text ? 'your own text' : rules ? many(rules, 'rule') : '',
    style.sample ? 'a sample' : '',
    style.sentences ? `${many(style.sentences, 'sentence')}${style.on ? '' : ' (off)'}` : '',
    style.words ? many(style.words, 'word') : '',
  ].filter(Boolean);
  return parts.join(', ');
};

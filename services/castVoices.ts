import type { SpeakerGender } from '../types';
import type { Voice } from './elevenLabsService';
import type { LibraryVoice } from './voiceFinder';
import { INDIAN_LANGUAGE_CODES, isIndianVoice, languageFit } from './indianVoices.ts';
import { isSadhguruVoice } from './speakerVoice.ts';
import { endingVoice } from '../server/lib/endingVoices.js';
import { indexVoice, languageName, parseVoiceQuery, searchVoices, speaksLanguage } from '../server/lib/voiceSearch.js';

/**
 * The Cast window's list: every voice of the account and of ElevenLabs'
 * public library, for one speaker, filtered and in order. No React here.
 */

/** A voice with what its row shows and what the list sorts by. */
export interface CastVoice {
  id: string;
  voice: Voice;
  /** Set when it is not on the account yet. */
  library?: LibraryVoice;
  /** "Aaditya" and "Rich, Deep and Suspenseful" of "Aaditya - Rich, Deep and Suspenseful". */
  title: string;
  tagline: string;
  language: string;
  gender: '' | 'male' | 'female';
  age: string;
  style: string;
  sadhguru: boolean;
  /** 2: the dub language is its own, 1: verified in it, 0: neither. */
  fit: number;
  indian: boolean;
  /** Set on a voice ElevenLabs is taking away: until when, and what it suggests in its place. */
  ending: ReturnType<typeof endingVoice>;
  index: ReturnType<typeof indexVoice>;
}

export type CastSort = 'best' | 'used' | 'newest' | 'name';
export type CastWhere = '' | 'mine' | 'library' | 'favourites';
export interface CastFilters {
  language: string;
  gender: string;
  age: string;
  style: string;
  where: CastWhere;
}
export const NO_FILTERS: CastFilters = { language: '', gender: '', age: '', style: '', where: '' };

const spaced = (text?: string) => (text || '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
const capital = (text: string) => (text ? text[0].toUpperCase() + text.slice(1) : '');

/** ElevenLabs' styles, in the order the filter lists them. */
export const VOICE_STYLES: Record<string, string> = {
  narrative_story: 'Narration',
  conversational: 'Conversation',
  informative_educational: 'Education',
  social_media: 'Social media',
  characters_animation: 'Characters',
  advertisement: 'Advertisement',
  entertainment_tv: 'Entertainment',
};
export const styleLabel = (style: string) => VOICE_STYLES[style] ?? capital(spaced(style));
export const AGE_LABELS: Record<string, string> = { young: 'Young', middle_aged: 'Middle-aged', old: 'Old' };
export const GENDER_LABELS: Record<string, string> = { male: 'Man', female: 'Woman' };

export const toCastVoice = (voice: Voice, dubLanguage: string, library?: LibraryVoice): CastVoice => {
  const name = (voice.name || '').trim() || voice.voice_id;
  const [title, ...rest] = name.split(/\s+[-–—|]\s+/);
  const labels = voice.labels || {};
  const index = indexVoice({ ...voice, name });
  return {
    id: voice.voice_id,
    voice,
    library: library?.on_account ? undefined : library,
    title,
    tagline: rest.join(' – ') || voice.description || capital(spaced(labels.description)),
    language: languageName(index.language),
    gender: index.gender as CastVoice['gender'],
    age: index.age,
    style: String(labels.use_case || ''),
    sadhguru: isSadhguruVoice(voice),
    fit: languageFit(voice, dubLanguage),
    indian: isIndianVoice(voice),
    ending: endingVoice(voice.voice_id),
    index,
  };
};

/**
 * The account's voices with how many use them: ElevenLabs leaves that out of
 * an account's copy of a library voice, and the library lists it under the
 * same ID.
 */
export const withUsers = (own: CastVoice[], library: CastVoice[]): CastVoice[] => {
  const users = new Map(library.map((v) => [v.id, v.voice.used_by]));
  return own.map((v) => (users.get(v.id) && !v.voice.used_by ? { ...v, voice: { ...v.voice, used_by: users.get(v.id) } } : v));
};

/** The code of a dub language: Hindi → hi, English → en; '' when the list has no filter for it. */
export const dubLanguageCode = (language: string): string => {
  if (INDIAN_LANGUAGE_CODES[language]) return INDIAN_LANGUAGE_CODES[language];
  const [token, more] = parseVoiceQuery(language).tokens;
  return token?.kind === 'language' && !more ? token.value : '';
};

/** What a speaker's voice is best to be: speaking the dub language, and of their gender. '' where it does not matter or is not known. */
export interface VoicePreference {
  language: string;
  gender: string;
}
export const voicePreference = (speaker: { gender?: SpeakerGender | null; sadhguru?: boolean }, dubLanguage: string): VoicePreference => ({
  language: dubLanguageCode(dubLanguage),
  gender: speaker.sadhguru || speaker.gender === 'man' ? 'male' : speaker.gender === 'woman' ? 'female' : '',
});

const passes = (v: CastVoice, f: CastFilters, favourites: Set<string>) =>
  (!f.language || speaksLanguage(v.index, f.language)) &&
  (!f.gender || v.gender === f.gender) &&
  (!f.age || v.age === f.age) &&
  (!f.style || v.style === f.style) &&
  (f.where !== 'favourites' || favourites.has(v.id)) &&
  (f.where !== 'library' || Boolean(v.voice.in_library));

export interface CastListInput {
  own: CastVoice[];
  /** Who the speaker is best voiced by. "Best" lists those first and leaves nobody out. */
  prefers?: VoicePreference;
  /** The library's voices that are what the speaker prefers, loaded so far, and whether there are more. */
  libraryFirst?: CastVoice[];
  libraryFirstMore?: boolean;
  /** Library voices loaded so far, in ElevenLabs' order for `sort`. */
  library: CastVoice[];
  /** More library voices can be loaded, or their first page is on its way. */
  libraryMore: boolean;
  /** How many library voices match in all; null when not known. */
  libraryTotal: number | null;
  filters: CastFilters;
  sort: CastSort;
  query: string;
  speaker: { voiceId?: string | null; sadhguru?: boolean };
  /** Voices other speakers have: two in one voice sound alike. */
  taken?: Set<string>;
  /** Voices picked lately, newest first. */
  recent: string[];
  favourites: Set<string>;
}

export interface CastList {
  rows: CastVoice[];
  /** How many voices match, loaded or not. */
  total: number;
  /** Matches of a search the filters leave out. */
  hidden: number;
}

/** Fewer matches than this and near spellings are listed too. */
const FEW_MATCHES = 5;

/** What "Most used" and "Newest" go by, the largest first. */
const sortValue = (v: CastVoice, sort: CastSort) => (sort === 'used' ? v.voice.used_by : v.voice.created_at_unix) || 0;

export const castList = ({ own, prefers, libraryFirst = [], libraryFirstMore = false, library, libraryMore, libraryTotal, filters, sort, query, speaker, taken, recent, favourites }: CastListInput): CastList => {
  const parsed = parseVoiceQuery(query);
  const searching = Boolean(parsed.id) || parsed.tokens.length > 0;
  const takesLibrary = filters.where === '' || filters.where === 'library';
  const lately = new Map(recent.map((id, i) => [id, i]));
  const recency = (v: CastVoice) => lately.get(v.id) ?? recent.length;
  // A clone nobody named, or listed under its ID, tells the user nothing: after those that do.
  const named = (v: CastVoice) => (/^[A-Za-z0-9]{20}$/.test(v.title) ? 0 : 1);
  // Nobody but Sadhguru is offered his voice first, and he is offered it before any other.
  const his = (v: CastVoice) => (v.sadhguru === Boolean(speaker.sadhguru) ? 1 : 0);

  // How well a voice speaks the language asked for: the filter's when one is set, else the dub's.
  const asked = filters.language;
  const fit = (v: CastVoice) =>
    !asked ? v.fit : !speaksLanguage(v.index, asked) ? 0 : v.index.language === asked || !v.index.speaks.has(asked) ? 2 : 1;

  const wantedLanguage = asked || prefers?.language || '';
  const wantedGender = filters.gender || prefers?.gender || '';
  /** A voice for this speaker. One that says no gender may be either. */
  const suits = (v: CastVoice) =>
    v.id === speaker.voiceId ||
    (Boolean(speaker.sadhguru) && v.sadhguru) ||
    ((!wantedLanguage || speaksLanguage(v.index, wantedLanguage)) && (!wantedGender || !v.gender || v.gender === wantedGender));

  let mine: CastVoice[];
  let near: CastVoice[] = [];
  let hidden = 0;
  if (searching) {
    const by = { indexOf: (v: CastVoice) => v.index, bonus: (v: CastVoice) => (favourites.has(v.id) ? 5 : 0) + v.fit * 6 + (v.indian ? 4 : 0) };
    const matches = searchVoices(own, parsed, { ...by, near: false });
    mine = matches.filter((v) => passes(v, filters, favourites));
    // Near spellings only once little else is found, and after the library's own matches.
    if (matches.length + library.length < FEW_MATCHES && !libraryMore)
      near = searchVoices(own, parsed, { ...by, near: 'only' }).filter((v) => passes(v, filters, favourites));
    hidden = matches.length - mine.length;
  } else {
    mine = own.filter((v) => passes(v, filters, favourites));
    if (sort === 'name') mine.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
    else if (sort === 'best')
      mine.sort(
        (a, b) =>
          Number(b.id === speaker.voiceId) - Number(a.id === speaker.voiceId) ||
          Number(suits(b)) - Number(suits(a)) ||
          his(b) - his(a) ||
          // One about to stop is listed, after those that stay.
          Number(Boolean(a.ending)) - Number(Boolean(b.ending)) ||
          Number(taken?.has(a.id) ?? false) - Number(taken?.has(b.id) ?? false) ||
          recency(a) - recency(b) ||
          Number(favourites.has(b.id)) - Number(favourites.has(a.id)) ||
          (wantedGender ? Number(Boolean(b.gender)) - Number(Boolean(a.gender)) : 0) ||
          named(b) - named(a) ||
          fit(b) - fit(a) ||
          Number(b.indian) - Number(a.indian) ||
          (b.voice.used_by || 0) - (a.voice.used_by || 0) ||
          a.title.localeCompare(b.title, undefined, { sensitivity: 'base' })
      );
  }

  const have = new Set(own.map((v) => v.id));
  const fresh = takesLibrary ? library.filter((v) => !have.has(v.id)) : [];
  const total = takesLibrary
    ? Math.max((libraryTotal ?? 0) + mine.filter((v) => !v.voice.in_library).length + near.length, mine.length + fresh.length + near.length)
    : mine.length + near.length;

  if (!searching && (sort === 'used' || sort === 'newest')) {
    const all = [...mine, ...fresh].sort((a, b) => sortValue(b, sort) - sortValue(a, sort));
    // Below the last library voice loaded, others may still come between: those rows wait for them.
    const last = takesLibrary && libraryMore ? (library.length ? sortValue(library[library.length - 1], sort) : Infinity) : -1;
    return { rows: all.filter((v) => sortValue(v, sort) >= last), total, hidden };
  }
  if (!searching && sort === 'best' && takesLibrary && (libraryFirst.length || libraryFirstMore)) {
    // Yours and the library's that suit the speaker, then all the others: those wait until the first are all in.
    const firstIds = new Set(libraryFirst.map((v) => v.id));
    const first = [...mine.filter(suits), ...libraryFirst.filter((v) => !have.has(v.id))];
    const others = libraryFirstMore ? [] : [...mine.filter((v) => !suits(v)), ...fresh.filter((v) => !firstIds.has(v.id))];
    return { rows: [...first, ...others], total: Math.max(total, first.length + others.length), hidden };
  }
  return { rows: [...mine, ...fresh, ...near], total, hidden };
};

/** How many of the account's own voices each value of a filter has, the other filters as they are; copies of library voices left out, as the library counts them. */
export const ownCounts = (own: CastVoice[], facet: 'language' | 'gender' | 'age' | 'style', values: string[], filters: CastFilters, favourites: Set<string>): Record<string, number> => {
  const withLibrary = filters.where === '' || filters.where === 'library';
  const rest = own.filter((v) => (!withLibrary || !v.voice.in_library) && passes(v, { ...filters, [facet]: '', where: withLibrary ? '' : filters.where }, favourites));
  const nothing = filters.where === 'library';
  return Object.fromEntries(values.map((value) => [value, nothing ? 0 : rest.filter((v) => passes(v, { ...NO_FILTERS, [facet]: value }, favourites)).length]));
};

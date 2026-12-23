import { useEffect, useRef, useState } from 'react';
import { apiGet, apiJson } from './apiClient';
import type { Voice } from './elevenLabsService';

/** A voice of ElevenLabs' public library. It must be added to the account before it can speak. */
export interface LibraryVoice extends Voice {
  public_owner_id: string;
  /** How many accounts have added it. */
  used_by: number;
  /** Why ElevenLabs does not let this account add it. */
  blocked?: string;
}

interface VoiceSearchAnswer {
  account: Voice[];
  library: LibraryVoice[];
  libraryTotal: number | null;
  libraryMore: boolean;
  libraryError: string | null;
  /** The last library page in it; -1 before the first. */
  page: number;
}

export interface VoiceFinder extends VoiceSearchAnswer {
  searching: boolean;
  /** The next page of library voices. */
  more: () => void;
}

const NOTHING: VoiceSearchAnswer = { account: [], library: [], libraryTotal: null, libraryMore: false, libraryError: null, page: -1 };
/** Typing has paused this long before ElevenLabs is asked. */
const TYPING_PAUSE_MS = 400;
/** Filters clicked one after another ask once. */
const PICKING_PAUSE_MS = 150;
/** Answers kept for this session, so going back a letter asks nothing. */
const ANSWERS_KEPT = 40;
const answers = new Map<string, VoiceSearchAnswer>();
const keep = (key: string, answer: VoiceSearchAnswer) => {
  answers.delete(key);
  answers.set(key, answer);
  if (answers.size > ANSWERS_KEPT) answers.delete(answers.keys().next().value!);
};

const uniqueVoices = <T extends Voice>(voices: T[]): T[] => [...new Map(voices.map((v) => [v.voice_id, v])).values()];

/** What to ask the library for; `q` is what is typed. */
export interface LibraryAsk {
  q?: string;
  language?: string;
  gender?: string;
  age?: string;
  use_cases?: string;
  sort?: string;
}

/** The query string of an ask, its page left out: the same ask has the same key. */
const askKey = (ask: LibraryAsk): string => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(ask)) if (value) params.set(key, value.trim().replace(/\s+/g, ' '));
  if (!params.has('q')) params.set('browse', '1');
  return params.toString();
};

/**
 * ElevenLabs' answer to an ask, a page at a time: the account's own voices for
 * what is typed (the list the app holds may still be loading, or older than a
 * new voice) and its public library. Null asks nothing.
 */
export const useVoiceLibrary = (ask: LibraryAsk | null): VoiceFinder => {
  const key = ask ? askKey(ask) : '';
  const [state, setState] = useState<{ key: string; answer: VoiceSearchAnswer; searching: boolean }>({ key: '', answer: NOTHING, searching: false });
  const asking = useRef<AbortController | null>(null);

  const load = async (page: number, before: VoiceSearchAnswer) => {
    asking.current?.abort();
    const controller = new AbortController();
    asking.current = controller;
    setState({ key, answer: { ...before, libraryError: null }, searching: true });
    try {
      const found = await apiGet<Omit<VoiceSearchAnswer, 'page'>>(`/elevenlabs/voice-search?${key}&page=${page}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const answer = {
        ...found,
        page,
        ...(page ? { account: before.account, library: uniqueVoices([...before.library, ...found.library]) } : {}),
      };
      // A page that failed on the server keeps what was there, to be asked for again.
      if (found.libraryError) Object.assign(answer, { page: page - 1, libraryTotal: before.libraryTotal, libraryMore: before.libraryMore });
      else keep(key, answer);
      setState({ key, answer, searching: false });
    } catch (err: any) {
      if (controller.signal.aborted) return;
      setState({ key, answer: { ...before, libraryError: err?.message || 'ElevenLabs did not answer.' }, searching: false });
    }
  };

  useEffect(() => {
    if (!key) {
      setState({ key: '', answer: NOTHING, searching: false });
      return;
    }
    const known = answers.get(key);
    if (known) {
      setState({ key, answer: known, searching: false });
      return () => asking.current?.abort();
    }
    setState({ key, answer: NOTHING, searching: true });
    const timer = setTimeout(() => void load(0, NOTHING), ask?.q ? TYPING_PAUSE_MS : PICKING_PAUSE_MS);
    return () => {
      clearTimeout(timer);
      asking.current?.abort();
    };
  }, [key]);

  // Until the effect above has run, the state is still the ask before.
  const current = state.key === key;
  return {
    ...(current ? state.answer : NOTHING),
    searching: current ? state.searching : Boolean(key),
    more: () => {
      if (key && current && !state.searching) void load(state.answer.page + 1, state.answer);
    },
  };
};

/** What is typed in a voice search, asked of ElevenLabs. `on` is off for Cartesia, whose whole library is already listed. */
export const useVoiceFinder = (text: string, on: boolean): VoiceFinder =>
  useVoiceLibrary(on && text.trim().length > 1 ? { q: text } : null);

/** How many library voices each value of one filter has, by value; those that could not be counted are left out. */
export const libraryCounts = async (facet: string, values: string[], ask: LibraryAsk): Promise<Record<string, number>> => {
  const params = new URLSearchParams({ facet, values: values.join(',') });
  for (const [key, value] of Object.entries(ask)) if (value && key !== facet && key !== 'sort' && key !== 'q') params.set(key, value);
  return (await apiGet<{ counts: Record<string, number> }>(`/elevenlabs/library-counts?${params}`)).counts;
};

/*
 * Voices picked from a search that the app's list does not have yet. The app
 * adds them to the list, and keeps them when an older list lands after.
 */
const VOICE_ADDED = 'dhvani:voice-added';
const added = new Map<string, Voice>();
export const announceVoice = (voice: Voice): void => {
  added.set(voice.voice_id, voice);
  window.dispatchEvent(new CustomEvent(VOICE_ADDED));
};
export const withAddedVoices = (voices: Voice[]): Voice[] => {
  if (!added.size) return voices;
  const have = new Set(voices.map((v) => v.voice_id));
  const missing = [...added.values()].filter((v) => !have.has(v.voice_id));
  return missing.length ? [...voices, ...missing] : voices;
};
export const onVoiceAdded = (listener: () => void): (() => void) => {
  window.addEventListener(VOICE_ADDED, listener);
  return () => window.removeEventListener(VOICE_ADDED, listener);
};

/** Adds a library voice to the ElevenLabs account and to the app's list. Returns its ID on the account. */
export const addLibraryVoice = async (voice: LibraryVoice): Promise<string> => {
  const { voice_id } = await apiJson<{ voice_id: string }>('/elevenlabs/voices/library', {
    body: { ownerId: voice.public_owner_id, voiceId: voice.voice_id, name: voice.name.trim() },
    // Sent once: a second send could add it twice.
    retry: false,
  });
  const { public_owner_id: _owner, used_by: _used, blocked: _blocked, ...own } = voice;
  announceVoice({ ...own, voice_id });
  return voice_id;
};

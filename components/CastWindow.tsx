import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Loader2, Play, Search, Square, Star, Users, X } from 'lucide-react';
import type { SpeakerGender } from '../types';
import type { Voice } from '../services/elevenLabsService';
import { isCartesiaVoice } from '../services/cartesiaService';
import { useFavoriteVoices } from '../services/favoriteVoicesService';
import {
  AGE_LABELS,
  castList,
  GENDER_LABELS,
  NO_FILTERS,
  ownCounts,
  styleLabel,
  toCastVoice,
  VOICE_STYLES,
  voicePreference,
  withUsers,
  type CastFilters,
  type CastSort,
  type CastVoice,
} from '../services/castVoices';
import { addLibraryVoice, announceVoice, libraryCounts, useVoiceLibrary, type LibraryAsk } from '../services/voiceFinder';
import { endingVoice } from '../server/lib/endingVoices.js';
import { languageName, VOICE_LANGUAGES } from '../server/lib/voiceSearch.js';
import { CenteredPanel } from './CenteredPanel';
import { Select, type SelectOption } from './Select';
import { StableLabel } from './StableLabel';
import { POPULAR_ELEVENLABS_VOICES, readRecentVoices, rememberVoice, VOICE_ENGINE_LABELS, type VoiceEngine } from './VoiceSelectorCard';

/** One speaker of the dub, as the window lists them. */
export interface CastWindowSpeaker {
  /** '' when a voice is picked for no speaker: the main voice, Text to speech. Alone, it has no list at the left. */
  name: string;
  label: string;
  color: string;
  /** 0 to 1; how much of the speech is theirs. */
  share: number | null;
  /** Who they are, when known: "Woman", "Sadhguru". */
  who: string;
  gender?: SpeakerGender | null;
  sadhguru?: boolean;
  /** The voice they have: their own, or the main voice for the lead. Null when they have none. */
  voiceId: string | null;
  /** Dhvani picked it, not the user. */
  auto?: boolean;
  /** The voice they have was not picked by the user here, so Dhvani may change it: they can say it stays. */
  canKeep?: boolean;
  /** The voice they have was never meant for them: they need one, as those without. */
  waits?: boolean;
  /** Without a voice: whose they speak in, when the user chose that. */
  like?: string | null;
  /** Without a voice, and rightly so: "Kept as is". */
  note?: string;
  /** Whom they sound like, sharing one voice. */
  sameAs?: string | null;
  /** Their own voice can be taken off them. */
  onLikeLead?: () => void;
  /** A line of theirs, original and dubbed. */
  line?: { source: string; target: string; time: string } | null;
}

interface CastWindowProps {
  open: boolean;
  /** The window's title; the cast of the dub when left out. */
  title?: string;
  onClose: () => void;
  speakers: CastWindowSpeaker[];
  /** Whose voices it opens on. */
  startWith: string;
  onPick: (speaker: string, voiceId: string) => void;
  /** Plays the speaker's line in the original; absent without its sound. */
  onHearOriginal?: (speaker: string) => void;
  /** The original or the dub is playing, and how to stop it. */
  mediaPlaying?: boolean;
  onStopMedia?: () => void;
  /** The button that reads the speaker's line in a voice of the account; absent where no text is read. */
  renderTry?: (speaker: string, voice: Voice) => React.ReactNode;
  voices: Voice[];
  loading: boolean;
  dubLanguage: string;
  engine: VoiceEngine;
  onEngineChange?: (engine: VoiceEngine) => void;
  onAutoCast?: () => void;
  autoCasting?: boolean;
  autoCastNote?: string | null;
  /** Dub & sync was pressed and has not started, for want of voices: who has none still, and the dub once nobody is left. */
  held?: { waiting: string[]; onDub: () => void } | null;
}

/** "Speaker 2", "Speaker 2 and Speaker 3", "Speaker 2, Speaker 3 and 4 more". */
const inWords = (names: string[]) => {
  const shown = names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names;
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown[0];
};

const ROW = 46;
/** Rows drawn above and below those in view. */
const SPARE_ROWS = 8;
/** This close to the end of the list, the library's next page is asked for. */
const NEAR_END_ROWS = 25;
const FEW_COLUMNS = 'grid items-center gap-3 px-4 grid-cols-[1.875rem_minmax(8.75rem,1fr)_5.5rem_4rem_6.5rem]';
const ALL_COLUMNS = `${FEW_COLUMNS} min-[1200px]:grid-cols-[1.875rem_minmax(10.5rem,1fr)_6.5rem_4rem_5.75rem_7.25rem_5rem_7.5rem]`;
const SORTS: { value: CastSort; label: string }[] = [
  { value: 'used', label: 'Most used' },
  { value: 'newest', label: 'Newest' },
  { value: 'name', label: 'Name' },
];
const LIBRARY_SORT: Record<CastSort, string> = { best: 'cloned_by_count', used: 'cloned_by_count', newest: 'created_date', name: 'cloned_by_count' };

const PlayButton: React.FC<{ voice: CastVoice; playing: boolean; onClick: () => void }> = ({ voice, playing, onClick }) => (
  <button
    type="button"
    tabIndex={-1}
    onClick={(e) => {
      e.stopPropagation();
      onClick();
    }}
    disabled={!voice.voice.preview_url}
    title={voice.voice.preview_url ? (playing ? 'Stop' : 'Play its sample') : 'This voice has no sample'}
    aria-label={`${playing ? 'Stop' : 'Play'} ${voice.title}`}
    className={`w-[30px] h-[30px] shrink-0 rounded-full grid place-items-center cursor-default disabled:opacity-40 ${
      playing ? 'bg-indigo-500 text-white' : 'bg-slate-800 text-slate-300 enabled:hover:bg-slate-700'
    }`}
  >
    {playing ? <Square className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current" />}
  </button>
);

/**
 * The Cast window (Mock A of docs/voice-window-2-mocks.html): the dub's
 * speakers at the left, and for the picked one every voice there is, the
 * account's and ElevenLabs' public library, at the right. Nothing is left out
 * unless the user filters: voices that speak the dub language and are of the
 * speaker's gender only come first. After a pick, the next speaker without a
 * voice opens.
 */
export const CastWindow: React.FC<CastWindowProps> = (props) => (
  <CenteredPanel open={props.open} onClose={props.onClose} label={props.title ?? 'Cast'} className="max-w-[102rem] h-full !overflow-hidden" layerClassName="z-[70]">
    <CastWindowBody {...props} />
  </CenteredPanel>
);

const CastWindowBody: React.FC<CastWindowProps> = ({
  title,
  onClose,
  speakers,
  startWith,
  onPick,
  onHearOriginal,
  mediaPlaying = false,
  onStopMedia,
  renderTry,
  voices,
  loading,
  dubLanguage,
  engine,
  onEngineChange,
  onAutoCast,
  autoCasting = false,
  autoCastNote,
  held = null,
}) => {
  const [who, setWho] = useState(startWith);
  const speaker = speakers.find((s) => s.name === who) ?? speakers[0];
  /** One voice for no speaker: nothing to list at the left, and done once it is picked. */
  const alone = speakers.length === 1 && speaker?.name === '';
  const [query, setQuery] = useState('');
  const typed = useDeferredValue(query.trim());
  const prefers = useMemo(
    () => voicePreference({ gender: speaker?.gender, sadhguru: speaker?.sadhguru }, dubLanguage),
    [speaker?.gender, speaker?.sadhguru, dubLanguage]
  );
  // Nothing is left out until the user filters: the speaker's language and gender only order the list.
  const [filters, setFilters] = useState<CastFilters>(NO_FILTERS);
  const [sort, setSort] = useState<CastSort>('best');
  const [recent, setRecent] = useState(readRecentVoices);
  const { favorites, isFavorite, toggleFavorite } = useFavoriteVoices();
  const favourites = useMemo(() => new Set(favorites.map((f) => f.id)), [favorites]);

  const own = useMemo(() => voices.map((v) => toCastVoice(v, dubLanguage)), [voices, dubLanguage]);
  // Cartesia lists its whole library with the account's voices.
  const hasLibrary = engine === 'elevenlabs';
  // Cartesia says nothing of a voice's age, style or users: no empty columns or filters for them.
  const COLUMNS = hasLibrary ? ALL_COLUMNS : FEW_COLUMNS;
  const WIDE = hasLibrary ? 'hidden min-[1200px]:block' : 'hidden';
  // The library has no order by name, and Cartesia none but that.
  const byName = !hasLibrary || filters.where === 'mine' || filters.where === 'favourites';
  const sortNow: CastSort = (sort === 'name' && !byName) || (sort !== 'name' && !hasLibrary) ? 'best' : sort;
  const ask: LibraryAsk | null =
    hasLibrary && (filters.where === '' || filters.where === 'library')
      ? {
          q: typed,
          language: filters.language,
          gender: filters.gender,
          age: filters.age,
          use_cases: filters.style,
          sort: typed ? '' : LIBRARY_SORT[sortNow],
        }
      : null;
  const found = useVoiceLibrary(ask);
  const library = useMemo(() => found.library.map((v) => toCastVoice(v, dubLanguage, v)), [found.library, dubLanguage]);
  // "Best" has the library's voices that suit the speaker before its others, so those are asked for on their own.
  const askFirst: LibraryAsk | null =
    ask && !typed && sortNow === 'best' && ((prefers.language && !filters.language) || (prefers.gender && !filters.gender))
      ? { ...ask, language: filters.language || prefers.language, gender: filters.gender || prefers.gender }
      : null;
  const foundFirst = useVoiceLibrary(askFirst);
  const libraryFirst = useMemo(() => foundFirst.library.map((v) => toCastVoice(v, dubLanguage, v)), [foundFirst.library, dubLanguage]);
  const firstMore = Boolean(askFirst) && (foundFirst.libraryMore || foundFirst.page < 0);
  /** The one the end of the list waits for: the suited voices until they are all in, then the rest. */
  const pages = firstMore ? foundFirst : found;
  // The account's voices ElevenLabs found and the list here lacks: still loading, or newer than it.
  const all = useMemo(() => {
    const have = new Set(own.map((v) => v.id));
    const more = found.account.filter((v) => !have.has(v.voice_id));
    return withUsers(more.length ? [...own, ...more.map((v) => toCastVoice(v, dubLanguage))] : own, [...library, ...libraryFirst]);
  }, [own, found.account, library, libraryFirst, dubLanguage]);

  const takenIds = speakers.flatMap((s) => (s.name !== speaker?.name && s.voiceId ? [s.voiceId] : [])).join(' ');
  const taken = useMemo(() => new Set(takenIds.split(' ')), [takenIds]);
  const list = useMemo(
    () =>
      castList({
        own: all,
        prefers,
        libraryFirst,
        libraryFirstMore: firstMore,
        library,
        libraryMore: found.libraryMore || (found.searching && found.page < 0),
        libraryTotal: found.libraryTotal,
        filters,
        sort: sortNow,
        query: typed,
        speaker: { voiceId: speaker?.voiceId, sadhguru: speaker?.sadhguru },
        taken,
        recent,
        favourites,
      }),
    [all, prefers, libraryFirst, firstMore, library, found.libraryMore, found.searching, found.page, found.libraryTotal, filters, sortNow, typed, speaker?.voiceId, speaker?.sadhguru, taken, recent, favourites]
  );

  // The picked row: the speaker's voice, else the first, until the user moves.
  const [pickedId, setPickedId] = useState<string | null>(null);
  const picked =
    list.rows.find((v) => v.id === pickedId) ??
    all.find((v) => v.id === (pickedId ?? speaker?.voiceId)) ??
    library.find((v) => v.id === pickedId) ??
    libraryFirst.find((v) => v.id === pickedId) ??
    list.rows[0] ??
    null;

  // --- Samples -----------------------------------------------------------
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const barRef = useRef<HTMLSpanElement | null>(null);
  const stop = useCallback(() => {
    audioRef.current?.pause();
    audioRef.current = null;
    setPlayingId(null);
    if (barRef.current) barRef.current.style.width = '0%';
  }, []);
  useEffect(() => stop, [stop]);
  const play = (v: CastVoice) => {
    const again = playingId === v.id;
    stop();
    if (again || !v.voice.preview_url) return;
    if (mediaPlaying) onStopMedia?.();
    const audio = new Audio(v.voice.preview_url);
    audioRef.current = audio;
    setPlayingId(v.id);
    const mineNow = () => audioRef.current === audio;
    audio.ontimeupdate = () => {
      if (mineNow() && barRef.current && audio.duration > 0) barRef.current.style.width = `${(audio.currentTime / audio.duration) * 100}%`;
    };
    audio.onended = () => mineNow() && stop();
    audio.play().catch(() => mineNow() && stop());
  };

  // --- The list on screen ------------------------------------------------
  const listRef = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState({ top: 0, height: 600, bar: 0 });
  const measure = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    const next = { top: el.scrollTop, height: el.clientHeight, bar: el.offsetWidth - el.clientWidth };
    setView((v) => (v.top === next.top && v.height === next.height && v.bar === next.bar ? v : next));
  }, []);
  useEffect(() => {
    measure();
    const observer = new ResizeObserver(measure);
    if (listRef.current) observer.observe(listRef.current);
    return () => observer.disconnect();
  }, [measure]);
  // Another speaker, search, filter or order starts from the top; a page added below does not.
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
    measure();
  }, [who, typed, filters, sortNow, engine, measure]);
  const first = Math.max(0, Math.floor(view.top / ROW) - SPARE_ROWS);
  const last = Math.min(list.rows.length, Math.ceil((view.top + view.height) / ROW) + SPARE_ROWS);
  const nearEnd = (view.top + view.height) / ROW > list.rows.length - NEAR_END_ROWS;
  const wantsMore = nearEnd && pages.libraryMore && !pages.searching && !pages.libraryError;
  useEffect(() => {
    if (wantsMore) pages.more();
  }, [wantsMore, pages.page, firstMore]); // eslint-disable-line react-hooks/exhaustive-deps

  const showRow = (i: number) => {
    const el = listRef.current;
    if (!el) return;
    if (i * ROW < el.scrollTop) el.scrollTop = i * ROW;
    else if ((i + 1) * ROW > el.scrollTop + el.clientHeight) el.scrollTop = (i + 1) * ROW - el.clientHeight;
  };
  /** The arrow keys go to the next voice and play it. */
  const move = (by: number) => {
    const at = picked ? list.rows.indexOf(picked) : -1;
    const to = Math.max(0, Math.min(list.rows.length - 1, at + by));
    const v = list.rows[to];
    if (!v || to === at) return;
    setPickedId(v.id);
    showRow(to);
    if (playingId !== v.id) play(v);
  };

  // --- Picking -----------------------------------------------------------
  const goTo = (name: string) => {
    stop();
    setWho(name);
    setPickedId(null);
    setQuery('');
    setFilters(NO_FILTERS);
    setAddError(null);
  };
  /** The voice suggested in place of one that stops, found by its ID, to hear and pick. */
  const showInstead = (id: string) => {
    stop();
    setFilters(NO_FILTERS);
    setQuery(id);
    setPickedId(id);
  };
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const use = async (v: CastVoice) => {
    if (!speaker || adding || (v.id === speaker.voiceId && !speaker.canKeep)) return;
    setPickedId(v.id);
    setAddError(null);
    let id = v.id;
    if (v.library) {
      setAdding(true);
      try {
        id = await addLibraryVoice(v.library);
      } catch (err: any) {
        if (alive.current) setAddError(err?.message || 'ElevenLabs did not add this voice.');
        return;
      } finally {
        if (alive.current) setAdding(false);
      }
      // Closed meanwhile: the voice is on the account, but nobody is given it unseen.
      if (!alive.current) return;
    } else if (!voices.some((x) => x.voice_id === id)) {
      announceVoice(v.voice);
    }
    onPick(speaker.name, id);
    setRecent(rememberVoice(id));
    if (alone) return onClose();
    const next = speakers.find((s) => s.name !== speaker.name && (s.waits || (!s.voiceId && !s.like && !s.note)));
    if (next) goTo(next.name);
    else setPickedId(id);
  };

  // --- Filters -----------------------------------------------------------
  const set = (patch: Partial<CastFilters>) => setFilters((now) => ({ ...now, ...patch }));
  const facets = useMemo(
    () => ({
      language: VOICE_LANGUAGES as string[],
      gender: Object.keys(GENDER_LABELS),
      age: Object.keys(AGE_LABELS),
      style: Object.keys(VOICE_STYLES),
    }),
    []
  );
  type Facet = keyof typeof facets;
  /** Library counts by facet, for the filters they were asked with; asked when a filter is about to open. */
  const [counts, setCounts] = useState<Record<string, Record<string, number>>>({});
  const countKey = (facet: Facet) => JSON.stringify([facet, { ...filters, [facet]: '', where: '' }]);
  const countFacet = (facet: Facet) => {
    const key = countKey(facet);
    if (!hasLibrary || counts[key] || filters.where === 'mine' || filters.where === 'favourites') return;
    setCounts((prev) => ({ ...prev, [key]: {} }));
    const values = facet === 'language' ? facets.language.slice(0, 15) : facets[facet];
    libraryCounts(facet === 'style' ? 'use_cases' : facet, values, { language: filters.language, gender: filters.gender, age: filters.age, use_cases: filters.style })
      .then((got) => alive.current && setCounts((prev) => ({ ...prev, [key]: got })))
      // Without counts the filter still works.
      .catch(() => alive.current && setCounts(({ [key]: _failed, ...rest }) => rest));
  };
  const optionsOf = (facet: Facet, any: string, label: (value: string) => string): SelectOption[] => {
    const lib = counts[countKey(facet)] ?? {};
    const mine = ownCounts(all, facet, facets[facet], filters, favourites);
    const alone = !hasLibrary || filters.where === 'mine' || filters.where === 'favourites';
    return [
      { value: '', label: any },
      ...facets[facet].map((value) => ({
        value,
        label: label(value),
        // Not on the picked one: the button would show it, and the count at the right says it.
        hint: value === filters[facet] ? undefined : alone ? mine[value].toLocaleString() : lib[value] === undefined ? undefined : (lib[value] + mine[value]).toLocaleString(),
      })),
    ];
  };
  const facetSelect = (facet: Facet, any: string, label: (value: string) => string) => (
    <span onPointerEnter={() => countFacet(facet)} onFocus={() => countFacet(facet)}>
      <Select
        size="sm"
        value={filters[facet]}
        onChange={(value) => set({ [facet]: value })}
        options={optionsOf(facet, any, label)}
        ariaLabel={any}
        menuWidth={220}
        className={filters[facet] ? '!bg-indigo-950 !border-indigo-500/50 !text-white' : ''}
      />
    </span>
  );
  const filtered = Object.values(filters).some(Boolean);
  const stillLooking = pages.searching || (loading && voices.length === 0);

  if (!speaker) return null;
  const inUse = picked?.id === speaker.voiceId;
  const canKeep = inUse && Boolean(speaker.canKeep);

  return (
    <div
      className={`flex-1 min-h-0 grid ${held ? 'grid-rows-[3.25rem_auto_minmax(0,1fr)_auto]' : 'grid-rows-[3.25rem_minmax(0,1fr)_auto]'} text-[13px] ${
        alone ? 'grid-cols-[minmax(0,1fr)]' : 'grid-cols-[14.5rem_minmax(0,1fr)] min-[1200px]:grid-cols-[17rem_minmax(0,1fr)]'
      }`}
      onKeyDown={(e) => {
        // A filter's button took the key to open its list.
        if (e.defaultPrevented) return;
        const at = e.target as HTMLElement;
        const typing = at.tagName === 'INPUT' || at.tagName === 'TEXTAREA';
        if (e.key === '/' && !typing) {
          e.preventDefault();
          document.getElementById('cast-voice-search')?.focus();
        } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.altKey && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          move(e.key === 'ArrowDown' ? 1 : -1);
        }
      }}
    >
      {/* Title, search, engine */}
      <header className="col-span-full flex items-center gap-4 pl-[18px] pr-3.5 border-b border-edge">
        <h2 className="shrink-0 w-[12rem] min-[1200px]:w-[14.5rem] truncate text-[14px] font-semibold text-slate-100">{title ?? `Cast · ${dubLanguage} dub`}</h2>
        <div className="relative flex-1 max-w-[41rem] min-w-0">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
          <input
            id="cast-voice-search"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPickedId(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) {
                // The first Esc empties the search; the next closes the window.
                e.stopPropagation();
                setQuery('');
              }
            }}
            placeholder="Name, language, man or woman, style, voice ID or link"
            aria-label="Search voices"
            spellCheck={false}
            autoComplete="off"
            className="w-full h-[34px] rounded-[9px] bg-slate-950 border border-slate-700 pl-8 pr-8 text-[13px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-100 cursor-default"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <span className="ml-auto flex items-center gap-2 shrink-0">
          {onEngineChange && (
            <Select
              size="sm"
              segmented
              value={engine}
              onChange={(value) => {
                // The other engine may not have what is filtered for.
                setFilters(NO_FILTERS);
                onEngineChange(value as VoiceEngine);
              }}
              options={(['elevenlabs', 'cartesia'] as const).map((e) => ({ value: e, label: VOICE_ENGINE_LABELS[e] }))}
              ariaLabel="Voice engine"
            />
          )}
          {onAutoCast && (
            <button
              type="button"
              onClick={onAutoCast}
              disabled={autoCasting}
              title="Listens to each speaker and gives them a voice of who they are. Voices you picked stay."
              className="h-[30px] px-3 rounded-lg border border-slate-700 text-[12px] text-slate-100 hover:bg-white/5 disabled:opacity-60 flex items-center gap-1.5 cursor-default"
            >
              {autoCasting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Users className="w-3.5 h-3.5" />}
              {autoCasting ? 'Listening…' : 'Auto cast'}
            </button>
          )}
          <button type="button" onClick={onClose} className="h-[30px] px-3.5 rounded-lg bg-slate-800 border border-slate-700 text-[12px] font-medium text-slate-100 hover:bg-slate-700 cursor-default">
            Done
          </button>
        </span>
      </header>

      {/* Why the dub has not started, and the way on */}
      {held && (
        <div role="status" className={`col-span-full flex items-center gap-3 px-4 py-2.5 border-b border-edge ${held.waiting.length ? 'bg-amber-500/10' : 'bg-emerald-500/10'}`}>
          {held.waiting.length > 0 ? <AlertTriangle className="w-4 h-4 shrink-0 text-amber-300" /> : <Check className="w-4 h-4 shrink-0 text-emerald-300" />}
          <p className="min-w-0 flex-1 text-[13px] leading-snug text-slate-100">
            {held.waiting.length > 0 ? (
              <>
                <b className="font-semibold">The dub has not started.</b> No voice is picked for {inWords(held.waiting)}. Pick one{held.waiting.length > 1 ? ' for each' : ''}{onAutoCast ? ', or press Auto cast' : ''}.
              </>
            ) : (
              'Everyone has a voice.'
            )}
          </p>
          <button
            type="button"
            onClick={held.onDub}
            disabled={held.waiting.length > 0 || autoCasting}
            className="h-[30px] px-3.5 shrink-0 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-[12px] font-semibold text-white disabled:bg-slate-800 disabled:text-slate-400 cursor-default"
          >
            Dub & sync
          </button>
        </div>
      )}

      {/* Speakers */}
      {!alone && <div className="min-h-0 overflow-y-auto custom-scrollbar border-r border-edge p-2.5 flex flex-col gap-1" role="listbox" aria-label="Speakers">
        {speakers.map((s) => {
          const on = s.name === speaker.name;
          const has = s.voiceId ? all.find((v) => v.id === s.voiceId) : null;
          const ending = endingVoice(s.voiceId);
          return (
            <div key={s.name} className="relative group">
              <button
                type="button"
                role="option"
                aria-selected={on}
                onClick={() => goTo(s.name)}
                className={`w-full text-left rounded-[10px] px-3 py-2.5 cursor-default ${on ? 'bg-indigo-950' : 'hover:bg-white/[0.03]'}`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span className="w-[9px] h-[9px] rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                  <span className="truncate font-semibold text-slate-100" title={s.label}>
                    {s.label}
                  </span>
                  {s.share !== null && <span className="ml-auto text-[11.5px] text-slate-500 tabular-nums">{Math.round(s.share * 100)}%</span>}
                </span>
                {s.who && <span className="block pl-[17px] text-[12px] text-slate-500">{s.who}</span>}
                <span className="block pl-[17px] pr-5 mt-1 truncate text-[12.5px] text-slate-300">
                  {s.voiceId ? (
                    <>
                      {has?.title ?? (isCartesiaVoice(s.voiceId) !== (engine === 'cartesia') ? `${isCartesiaVoice(s.voiceId) ? 'A Cartesia' : 'An ElevenLabs'} voice` : null) ?? POPULAR_ELEVENLABS_VOICES.find((v) => v.id === s.voiceId)?.name ?? ending?.name ?? (loading ? 'Loading voices…' : 'Voice not in your list')}
                      {s.auto && <span className="text-slate-500" title="Dhvani picked this voice"> · picked by Dhvani</span>}
                    </>
                  ) : s.note ? (
                    <span className="text-slate-500">{s.note}</span>
                  ) : s.like ? (
                    `Speaks like ${s.like}`
                  ) : (
                    <span className="text-amber-300" title="Dub & sync does not start while anyone is without one">No voice yet</span>
                  )}
                </span>
                {s.waits && s.voiceId && (
                  <span className="mt-1 pl-[17px] flex items-center gap-1 text-[11.5px] text-amber-300" title={`Nobody picked this voice for ${s.label}: pick one, or keep it`}>
                    <AlertTriangle className="w-3 h-3 shrink-0" /> <span className="truncate">Not picked for them</span>
                  </span>
                )}
                {ending && (
                  <span className="mt-1 pl-[17px] flex items-center gap-1 text-[11.5px] text-amber-300" title={`ElevenLabs is taking ${ending.name} away${ending.instead ? ` and suggests ${ending.instead.name}` : ''}`}>
                    <AlertTriangle className="w-3 h-3 shrink-0" /> <span className="truncate">{ending.note}</span>
                  </span>
                )}
                {s.sameAs && (
                  <span className="mt-1 pl-[17px] flex items-center gap-1 text-[11.5px] text-amber-300" title={`${s.label} and ${s.sameAs} will sound alike`}>
                    <AlertTriangle className="w-3 h-3 shrink-0" /> <span className="truncate">Same voice as {s.sameAs}</span>
                  </span>
                )}
              </button>
              {s.onLikeLead && (
                <button
                  type="button"
                  onClick={s.onLikeLead}
                  title={`Take this voice off ${s.label}`}
                  aria-label={`Take this voice off ${s.label}`}
                  className="absolute right-2 bottom-2 p-1 rounded-md text-slate-500 hover:text-slate-100 hover:bg-white/10 opacity-0 group-hover:opacity-100 focus:opacity-100 cursor-default"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        })}
        {autoCastNote && <p className="px-3 py-2 text-[11.5px] text-slate-400 leading-snug" role="status">{autoCastNote}</p>}
      </div>}

      {/* The speaker's line, the filters, the voices */}
      <div className="min-w-0 min-h-0 flex flex-col">
        {speaker.line && (
          <div className="flex items-center gap-3 px-4 pt-3">
            {onHearOriginal && (
              <button
                type="button"
                onClick={() => {
                  stop();
                  if (mediaPlaying) onStopMedia?.();
                  else onHearOriginal(speaker.name);
                }}
                title={mediaPlaying ? 'Stop' : `Hear ${speaker.label} in the original`}
                aria-label={mediaPlaying ? 'Stop' : `Hear ${speaker.label} in the original`}
                className="w-[30px] h-[30px] shrink-0 rounded-full grid place-items-center bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-default"
              >
                {mediaPlaying ? <Square className="w-3 h-3 fill-current" /> : <Play className="w-3 h-3 fill-current" />}
              </button>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-medium text-slate-100" title={speaker.line.source}>{speaker.line.source}</p>
              {speaker.line.target && <p className="truncate text-[12px] leading-5 text-slate-500" title={speaker.line.target}>{speaker.line.target}</p>}
            </div>
            <span className="shrink-0 text-[12px] text-slate-500 hidden min-[1200px]:block">
              {speaker.label} in the original, {speaker.line.time}
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5 px-4 py-3">
          {facetSelect('language', 'Any language', languageName)}
          {facetSelect('gender', 'Man or woman', (v) => GENDER_LABELS[v])}
          {hasLibrary && facetSelect('age', 'Any age', (v) => AGE_LABELS[v])}
          {hasLibrary && facetSelect('style', 'Any style', styleLabel)}
          <Select
            size="sm"
            value={filters.where}
            onChange={(value) => set({ where: value as CastFilters['where'] })}
            options={[
              { value: '', label: hasLibrary ? 'Mine and library' : 'All voices' },
              ...(hasLibrary
                ? [
                    { value: 'mine', label: 'On my account' },
                    { value: 'library', label: 'ElevenLabs library' },
                  ]
                : []),
              { value: 'favourites', label: 'Favourites', hint: favorites.length ? String(favorites.length) : undefined },
            ]}
            ariaLabel="Voices from"
            className={filters.where ? '!bg-indigo-950 !border-indigo-500/50 !text-white' : ''}
          />
          {filtered && (
            <button type="button" onClick={() => setFilters(NO_FILTERS)} className="px-1.5 text-[12px] text-indigo-300 hover:underline cursor-default">
              Show all voices
            </button>
          )}
          <span className="ml-auto flex items-center gap-2.5 text-[12px] text-slate-400">
            {(found.searching || foundFirst.searching) && <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-500" aria-label="Asking ElevenLabs" />}
            <span aria-live="polite">
              <b className="font-semibold text-slate-100 tabular-nums">{list.total.toLocaleString()}</b> {list.total === 1 ? 'voice' : 'voices'}
            </span>
            {typed ? (
              <span className="px-2">Best match first</span>
            ) : (
              <Select
                size="sm"
                value={sortNow}
                onChange={(value) => setSort(value as CastSort)}
                options={[
                  { value: 'best', label: `Best for ${alone ? dubLanguage : speaker.label}` },
                  ...SORTS.filter((s) => (s.value === 'name' ? byName : hasLibrary)),
                ]}
                ariaLabel="Order"
              />
            )}
          </span>
        </div>

        <div className={`${COLUMNS} h-7 shrink-0 border-y border-edge text-[11px] text-slate-500`} style={{ paddingRight: `calc(var(--spacing) * 4 + ${view.bar}px)` }} aria-hidden="true">
          <span />
          <span>Voice</span>
          <span>Language</span>
          <span>Who</span>
          <span className={WIDE}>Age</span>
          <span className={WIDE}>Style</span>
          <span className={`${WIDE} text-right`}>Used by</span>
          <span />
        </div>

        <div
          ref={listRef}
          onScroll={measure}
          tabIndex={0}
          role="listbox"
          aria-label={`Voices for ${alone ? dubLanguage : speaker.label}`}
          aria-activedescendant={picked ? `cast-voice-${picked.id}` : undefined}
          className="flex-1 min-h-0 overflow-y-scroll custom-scrollbar relative focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-indigo-500/60"
        >
          <div style={{ height: list.rows.length * ROW }} className="relative">
            {list.rows.slice(first, last).map((v, n) => {
              const i = first + n;
              const on = v === picked;
              const speakersOfIt = alone ? [] : speakers.filter((s) => s.voiceId === v.id);
              const star = isFavorite(v.id);
              return (
                <div
                  key={v.id}
                  id={`cast-voice-${v.id}`}
                  role="option"
                  aria-selected={on}
                  onClick={() => {
                    setPickedId(v.id);
                    listRef.current?.focus({ preventScroll: true });
                  }}
                  onDoubleClick={() => !v.library && void use(v)}
                  style={{ top: i * ROW, height: ROW }}
                  className={`group absolute inset-x-0 ${COLUMNS} cursor-default ${on ? 'bg-indigo-950' : 'hover:bg-white/[0.03]'}`}
                >
                  <PlayButton voice={v} playing={playingId === v.id} onClick={() => { setPickedId(v.id); play(v); }} />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span className="truncate font-semibold text-slate-100" title={v.voice.name}>{v.title}</span>
                      {!v.library && (
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFavorite({ id: v.id, name: v.voice.name, category: v.voice.category, gender: v.gender, accent: v.voice.labels?.accent || '', previewUrl: v.voice.preview_url });
                          }}
                          title={star ? 'Remove from favourites' : 'Add to favourites'}
                          aria-label={star ? `Remove ${v.title} from favourites` : `Add ${v.title} to favourites`}
                          className={`shrink-0 p-0.5 cursor-default ${star ? 'text-amber-300' : 'text-slate-500 hover:text-amber-200 opacity-0 group-hover:opacity-100'}`}
                        >
                          <Star className={`w-3 h-3 ${star ? 'fill-current' : ''}`} />
                        </button>
                      )}
                    </span>
                    <span className="block truncate text-[12px] text-slate-500" title={v.voice.description || v.tagline}>
                      {v.ending && <span className="text-amber-300">{v.ending.note} · </span>}
                      {v.tagline}
                    </span>
                  </span>
                  <span className="truncate text-[12px] text-slate-400">{v.language}</span>
                  <span className="truncate text-[12px] text-slate-400">{GENDER_LABELS[v.gender] ?? ''}</span>
                  <span className={`${WIDE} truncate text-[12px] text-slate-400`}>{AGE_LABELS[v.age] ?? ''}</span>
                  <span className={`${WIDE} truncate text-[12px] text-slate-400`}>{styleLabel(v.style)}</span>
                  <span className={`${WIDE} text-right text-[12px] text-slate-400 tabular-nums`}>{v.voice.used_by ? v.voice.used_by.toLocaleString() : ''}</span>
                  <span className="justify-self-end flex items-center gap-1.5 text-[12px] text-slate-500">
                    {speakersOfIt.map((s) => (
                      <span key={s.name} className="w-2 h-2 rounded-full" style={{ backgroundColor: s.color }} title={`${s.label} speaks in it`} />
                    ))}
                    {v.id === speaker.voiceId ? (
                      <span className="text-indigo-300 font-medium">In use</span>
                    ) : (
                      <>
                        <span className={on ? 'hidden' : 'group-hover:hidden'}>{v.library || (!hasLibrary && v.voice.category !== 'cloned') ? '' : 'Mine'}</span>
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={(e) => {
                            e.stopPropagation();
                            void use(v);
                          }}
                          disabled={adding || Boolean(v.library?.blocked)}
                          title={
                            v.library?.blocked
                              ? 'ElevenLabs does not let this account add it'
                              : v.library
                                ? 'Adds it to your ElevenLabs account, then uses it here'
                                : alone ? 'Use this voice' : `Give it to ${speaker.label}`
                          }
                          className={`px-2.5 py-1 rounded-[7px] border border-slate-700 text-slate-100 hover:bg-white/10 disabled:opacity-50 cursor-default ${on ? '' : 'hidden group-hover:block'}`}
                        >
                          {v.library ? 'Add and use' : 'Use'}
                        </button>
                      </>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
          {list.rows.length === 0 && (
            <p className="px-5 py-10 text-center text-slate-400">
              {stillLooking ? 'Looking for voices…' : filters.where === 'favourites' && !typed ? 'No favourites here yet. Star a voice to keep it.' : typed ? `No voices match “${typed}”.` : 'No voices match these filters.'}
            </p>
          )}
          {list.hidden > 0 && (
            <p className="px-5 py-3 text-center text-[12px] text-slate-400">
              {list.hidden.toLocaleString()} more of your voices match without the filters.{' '}
              <button type="button" onClick={() => setFilters(NO_FILTERS)} className="text-indigo-300 hover:underline cursor-default">
                Show them
              </button>
            </p>
          )}
          {pages.libraryError ? (
            <p className="px-5 py-3 text-center text-[12px] text-amber-300">
              The ElevenLabs library did not answer: {pages.libraryError}{' '}
              <button type="button" onClick={pages.more} className="text-indigo-300 hover:underline cursor-default">
                Try again
              </button>
            </p>
          ) : (
            pages.searching && list.rows.length > 0 && <p className="px-5 py-3 text-center text-[12px] text-slate-500">Loading more voices…</p>
          )}
        </div>
      </div>

      {/* The picked voice */}
      <footer className="col-span-full min-h-[4.25rem] py-2.5 flex items-center gap-3.5 px-4 border-t border-edge">
        {picked && (
          <>
            <PlayButton voice={picked} playing={playingId === picked.id} onClick={() => play(picked)} />
            <div className="w-[12rem] min-[1200px]:w-[16rem] min-w-0 shrink-0">
              <p className="truncate font-semibold text-slate-100" title={picked.voice.name}>{picked.title}</p>
              {picked.ending ? (
                <p className="truncate text-[12px] text-amber-300" title={`ElevenLabs is taking ${picked.ending.name} away`}>{picked.ending.note}</p>
              ) : (
                <p className="truncate text-[12px] text-slate-500" title={picked.voice.description}>{picked.tagline || [GENDER_LABELS[picked.gender], picked.language].filter(Boolean).join(', ')}</p>
              )}
            </div>
            <span className="flex-1 max-w-[19rem] h-1 rounded-full bg-slate-700 overflow-hidden" aria-hidden="true">
              <span ref={barRef} className="block h-full bg-indigo-300" style={{ width: 0 }} />
            </span>
            {addError && <p role="alert" className="min-w-0 truncate text-[12px] text-rose-300" title={addError}>{addError}</p>}
            <span className="ml-auto flex items-center gap-2 shrink-0" onClickCapture={stop}>
              {picked.ending?.instead && (
                <button
                  type="button"
                  onClick={() => showInstead(picked.ending!.instead!.id)}
                  title={`The voice ElevenLabs suggests in place of ${picked.ending.name}. Hear it first: it is not the same voice`}
                  className="h-9 px-3.5 rounded-[9px] border border-slate-700 text-[13px] text-slate-100 hover:bg-white/5 cursor-default"
                >
                  See {picked.ending.instead.name} instead
                </button>
              )}
              {!picked.library && renderTry?.(speaker.name, picked.voice)}
              <button
                type="button"
                onClick={() => void use(picked)}
                disabled={(inUse && !canKeep) || adding || Boolean(picked.library?.blocked)}
                title={canKeep ? 'In use now. Kept, it is never changed by itself' : picked.library ? 'Adds it to your ElevenLabs account first' : undefined}
                className="h-9 px-[18px] rounded-[9px] bg-indigo-500 hover:bg-indigo-600 text-[13px] font-semibold text-white disabled:bg-slate-800 disabled:text-slate-400 cursor-default"
              >
                <StableLabel at={adding ? 1 : 0}>
                  {[
                    alone
                      ? canKeep ? 'Keep this voice' : inUse ? 'In use' : picked.library ? 'Add and use' : 'Use this voice'
                      : `${canKeep ? 'Keep' : inUse ? 'In use' : picked.library ? 'Add and use' : 'Use'} for ${speaker.label}`,
                    'Adding…',
                  ]}
                </StableLabel>
              </button>
            </span>
          </>
        )}
      </footer>
    </div>
  );
};

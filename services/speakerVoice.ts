import type { AudioSegment, BatchJob, SpeakerGender, SpeakerProfile, SpeakerVoice } from '../types';
import type { Voice } from './elevenLabsService';
import { apiUpload } from './apiClient.ts';
import { audioBufferToWav, readRange } from './audioService.ts';
import type { WaveAudio } from './waveform.ts';
import { INDIAN_LANGUAGE_CODES, isIndianVoice, languageFit } from './indianVoices.ts';
import { isLastingVoice } from '../server/lib/endingVoices.js';
import { listSpeakers, speakerOf } from './speakers.ts';
import { genderOfPitch, middlePitch } from './voicePitch.ts';

/**
 * "Listen for man / woman" in the Cast: a few of each speaker's own lines are
 * sent to the text model, which says whether the voice sounds like a man's or
 * a woman's. It is only a suggestion: the gender the translation uses is
 * still the one the user sets, and nothing is set until they accept it.
 */

/** Who a voice is: one adult man or woman, a child, or several people at once. */
export type SpeakerKind = 'man' | 'woman' | 'child' | 'crowd';

/**
 * What the model heard in one speaker's clip. `voice` is the gender the
 * translation can use (a boy is 'man', a girl 'woman'), `kind` who the voice
 * is; both null when it was not sure. `sadhguru` is how sure it is that the
 * speaker is Sadhguru himself.
 */
export interface HeardVoice {
  voice: SpeakerGender | null;
  kind: SpeakerKind | null;
  sure: number;
  sadhguru: number;
  /** Told by the pitch alone, as the model could not be reached: man or woman, never who. */
  byPitch?: true;
}

/** A heard "this is Sadhguru" below this is not acted on. */
export const SADHGURU_SURE_ENOUGH = 0.8;
/** More likely Sadhguru than not: enough once the user has a voice kept for him, and nobody else in the file is him. */
const SADHGURU_LIKELY = 0.5;
/** Below this the model heard someone else (it is told to say 0 for that). */
const SADHGURU_MAYBE = 0.2;

/** About this much of a speaker is heard: enough to judge, little to send. */
const WANT_SECONDS = 12;
const MAX_SECONDS = 20;
/** Lines shorter than this are mostly breath and edges. */
const MIN_LINE_SECONDS = 0.8;
/** Rate the clip is sent at: the voice only needs to be heard, not played. */
const LISTEN_SAMPLE_RATE = 16000;
/** Quiet between the joined lines, so they don't run into each other. */
const JOIN_GAP = 0.25;

/**
 * Which parts of the file to send for `speaker`: their longest lines that no
 * one else talks over, up to about WANT_SECONDS, in file order. Falls back to
 * talked-over lines only when the speaker has nothing else.
 */
export const speakerClipRanges = (segments: AudioSegment[], speaker: string): { start: number; end: number }[] => {
  const mine = segments.filter((s) => speakerOf(s) === speaker && s.endTime - s.startTime >= MIN_LINE_SECONDS);
  const others = segments.filter((s) => speakerOf(s) !== speaker);
  const clear = mine.filter((s) => !others.some((o) => o.startTime < s.endTime && o.endTime > s.startTime));
  const pool = (clear.length ? clear : mine).slice().sort((a, b) => b.endTime - b.startTime - (a.endTime - a.startTime));
  const picked: { start: number; end: number }[] = [];
  let total = 0;
  for (const s of pool) {
    if (total >= WANT_SECONDS) break;
    const length = Math.min(s.endTime - s.startTime, MAX_SECONDS - total);
    if (length < MIN_LINE_SECONDS) break;
    picked.push({ start: s.startTime, end: s.startTime + length });
    total += length;
  }
  return picked.sort((a, b) => a.start - b.start);
};

/** The ranges joined into one small mono clip. */
const clipOf = async (audio: WaveAudio, ranges: { start: number; end: number }[]): Promise<AudioBuffer> => {
  const seconds = ranges.reduce((sum, r) => sum + (r.end - r.start) + JOIN_GAP, 0);
  const context = new OfflineAudioContext(1, Math.max(1, Math.ceil(seconds * LISTEN_SAMPLE_RATE)), LISTEN_SAMPLE_RATE);
  let at = 0;
  for (const r of ranges) {
    const source = context.createBufferSource();
    // Only the line itself, read from the file when the original is held as its peaks.
    source.buffer = await readRange(audio, r.start, r.end);
    source.connect(context.destination);
    source.start(at, 0, r.end - r.start);
    at += r.end - r.start + JOIN_GAP;
  }
  return context.startRendering();
};

/**
 * Hears `speaker` in the original, or null when they have no line long enough
 * to judge. When the model cannot be reached, their pitch says man or woman.
 */
export const hearSpeakerVoice = async (
  buffer: WaveAudio,
  segments: AudioSegment[],
  speaker: string,
  signal?: AbortSignal
): Promise<HeardVoice | null> => {
  const ranges = speakerClipRanges(segments, speaker);
  if (!ranges.length) return null;
  const form = new FormData();
  const clip = await clipOf(buffer, ranges);
  form.append('file', audioBufferToWav(clip), 'speaker.wav');
  let heard: HeardVoice;
  try {
    heard = await apiUpload<HeardVoice>('/gemini/speaker-voice', form, { signal });
  } catch (err) {
    // Stopped by the user or replaced by another listen: no answer is wanted. Out of time still is.
    if (signal?.aborted && signal.reason?.name !== 'TimeoutError') throw err;
    const voice = genderOfPitch(middlePitch(clip.getChannelData(0), clip.sampleRate));
    if (!voice) throw err;
    return { voice, kind: voice, sure: 0.7, sadhguru: 0, byPitch: true };
  }
  const kind = (['man', 'woman', 'child', 'crowd'] as const).find((k) => k === heard.kind) ?? null;
  return {
    voice: heard.voice === 'man' || heard.voice === 'woman' ? heard.voice : null,
    // An older server says only man or woman.
    kind: kind ?? (heard.voice === 'man' || heard.voice === 'woman' ? heard.voice : null),
    sure: Number(heard.sure) || 0,
    sadhguru: Number(heard.sadhguru) || 0,
  };
};

/** A voice's gender from its ElevenLabs/Cartesia labels, or null when it has none we read. */
export const voiceGender = (voice: Pick<Voice, 'labels'>): SpeakerGender | null => {
  const g = String(voice.labels?.gender || '').trim().toLowerCase();
  return g === 'male' || g === 'man' ? 'man' : g === 'female' || g === 'woman' ? 'woman' : null;
};

const SADHGURU = /sadh?guru/i;
/**
 * A child's own voice, as its name or labels say it: "Little girl", "Young
 * Boy", "Innocent Kid Narrator", "Kids Show Character". "Girl Next Door",
 * "Lover Boy", "Children's Storyteller" and "Teacher for Kids" are grown-ups,
 * and most voices with such a word in their name are.
 */
const CHILD = /\b(little|small|tiny|baby|first[- ]grade) (girl|boy|kid|child)\b|\byoung (\w+ )?(boy|kid|child)\b|\b(kid|child) (narrator|character|voice|actor)\b|\bthe kid\b|\bkids?\b.*\bcharacter\b|\btoddler\b/i;
/** The same, in what its maker wrote about it. */
const CHILD_TOLD = /\bvoice of an? (\w+ )?(little|young) (girl|boy|child|kid)\b|\bchild['’]s voice\b/i;
const GROWN_UP = /middle|old|adult/i;
/** A grown-up's voice of a playful kind ("Girl Next Door", "Teacher for Kids"): a man's or a woman's, taken after the plain ones. */
const PLAYFUL = /\b(child|children|kids?|boy|girl|teen|teenager|teenage)\b/i;
const CROWD = /\b(crowd|chorus|choir|group|audience|ensemble)\b/i;

/** A speaker named as Sadhguru ("Sadhguru", "Sadguru"). */
export const isSadhguruName = (name: string) => SADHGURU.test(name || '');

/** One of the account's Sadhguru voices (a clone named for him). */
export const isSadhguruVoice = (voice: Pick<Voice, 'name'>) => SADHGURU.test(voice.name || '');

/** Whether a speaker is Sadhguru: by the name they were given, or heard in the original. */
export const speakerIsSadhguru = (name: string, heard?: Pick<HeardVoice, 'sadhguru'> | null) =>
  isSadhguruName(name) || (heard?.sadhguru ?? 0) >= SADHGURU_SURE_ENOUGH;

/**
 * Who a library voice is, from its name and labels: a child's or a crowd's
 * voice when it says so, else its labelled gender; null when it says neither.
 */
export const voiceKind = (voice: Pick<Voice, 'name' | 'labels' | 'description'>): SpeakerKind | null => {
  const l = voice.labels || {};
  const words = [voice.name, l.description, l.descriptive, l.use_case];
  if (words.some((w) => CROWD.test(w || ''))) return 'crowd';
  const age = String(l.age || '');
  if (/child|kid/i.test(age) || (!GROWN_UP.test(age) && (words.some((w) => CHILD.test(w || '')) || CHILD_TOLD.test(voice.description || '')))) return 'child';
  return voiceGender(voice);
};

type Engine = 'elevenlabs' | 'cartesia';
const onEngine = (voice: Voice, engine: Engine) => (engine === 'cartesia' ? voice.provider === 'cartesia' : voice.provider !== 'cartesia');
/** The dub language's own voices first: named for it, then labelled or verified in it. */
const languageScore = (voice: Voice, language: string) =>
  (language && new RegExp(`\\b${language.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(voice.name || '') ? 3 : 0) + languageFit(voice, language);

/** Where a voice stands in the voices used before (0 = last used), or past them all. */
const usedRank = (used: string[], voice: Voice) => {
  const at = used.indexOf(voice.voice_id);
  return at < 0 ? used.length : at;
};

/** The names an Indian language goes by in voice names, where it has more than one. */
const LANGUAGE_NAMES: Record<string, string> = { Bengali: 'bengali|bangla', Odia: 'odia|oriya' };
const namesLanguage = (voice: Pick<Voice, 'name'>, language: string) =>
  new RegExp(`\\b(${LANGUAGE_NAMES[language] ?? language})\\b`, 'i').test(voice.name || '');

/**
 * Whether a voice was made for another Indian language than the dub's: "Sadhguru
 * Malayalam" on a Hindi dub. One that says no language, or a dub that is not in
 * an Indian language, is never called wrong.
 */
export const madeForOtherLanguage = (voice: Pick<Voice, 'name' | 'labels' | 'verified_languages'>, language: string): boolean => {
  if (!INDIAN_LANGUAGE_CODES[language] || namesLanguage(voice, language) || languageFit(voice, language) === 2) return false;
  const label = String(voice.labels?.language || '').toLowerCase().split(/[-_]/)[0];
  return Object.entries(INDIAN_LANGUAGE_CODES).some(([name, code]) => name !== language && (code === label || namesLanguage(voice, name)));
};

/** A word of a voice's name by itself, "_" and digits beside it or not ("Sadhguru_Kan_S_1"). */
const hasWord = (name: string, words: string) => new RegExp(`(?<!\\p{L})(${words})(?!\\p{L})`, 'iu').test(name);
/** Short for a language in the names of Sadhguru's voices: "Sadhguru Mal Test", "sadhguru tel org". */
const SHORT_NAMES: Record<string, string> = { Telugu: 'tel', Kannada: 'kan', Malayalam: 'mal', Gujarati: 'guj', Nepali: 'nep' };
/** Languages from outside India his voices are named for, in full or short. */
const FOREIGN_NAMES =
  'arabic|chinese|czech|dutch|french|fr|german|indonesian|italian|ita|japanese|korean|kr|persian|polish|portuguese|romanian|ro|russian|slovak|spanish|es|thai|turkish|ukrainian|ua|vietnamese';
const hisNameSays = (name: string, language: string) => hasWord(name, [LANGUAGE_NAMES[language] ?? language, SHORT_NAMES[language]].filter(Boolean).join('|'));

/**
 * How right one of Sadhguru's voices is for a dub language, by its label and
 * name: 5 labelled for it and named for it alone, 4 labelled, 3 named for it,
 * 2 for none in particular (a general clone, which an account mostly labels
 * English or not at all), 1 named for it but labelled another, 0 another
 * language's.
 */
const hisLanguageFit = (voice: Voice, language: string): number => {
  const name = voice.name || '';
  const label = String(voice.labels?.language || '').toLowerCase().split(/[-_]/)[0];
  const named = hisNameSays(name, language);
  const another = hasWord(name, FOREIGN_NAMES) || Object.keys(INDIAN_LANGUAGE_CODES).some((other) => other !== language && hisNameSays(name, other));
  if (label && label === (language === 'English' ? 'en' : INDIAN_LANGUAGE_CODES[language])) return hasWord(name, LANGUAGE_NAMES[language] ?? language) && !another ? 5 : 4;
  if (label && label !== 'en') return named ? 1 : 0;
  if (named) return 3;
  return another ? 0 : 2;
};
/** Of equals: a trial, or one its name calls older, stands last, and of the general ones a professional clone (made from long recordings) first. */
const TRIAL = 'test|sample|demo|prova|trial|copy|older';
const hisMake = (voice: Voice, fit: number) => (hasWord(voice.name || '', TRIAL) ? 0 : fit === 2 && voice.category === 'professional' ? 2 : 1);

/** What a voice is looked for with: the dub's language and engine, the voices of earlier dubs, and the memory's, by speaker. */
export interface VoiceWish {
  language: string;
  engine: Engine;
  used?: string[];
  remembered?: Record<string, string>;
}

/** The voice the user keeps for Sadhguru in this dub language (services/memory.ts), while it is on the account and on this engine. */
export const sadhguruVoiceKept = (voices: Voice[], { engine, remembered = {} }: Pick<VoiceWish, 'engine' | 'remembered'>): Voice | null =>
  voices.find((voice) => voice.voice_id === remembered.sadhguru && onEngine(voice, engine)) ?? null;

/**
 * The Sadhguru voice for a dub: the one the user keeps for him in the language;
 * else the one last used in it, whatever its name says (an account may have
 * hundreds of his, and only the user knows which is right); else one made for
 * the language, or a general clone of him, never one of another language while
 * there is any other.
 */
export const sadhguruVoiceFor = (voices: Voice[], wish: VoiceWish): Voice | null => {
  const { language, engine, used = [] } = wish;
  const kept = sadhguruVoiceKept(voices, wish);
  if (kept) return kept;
  return (
    voices
      .map((voice, order) => ({ voice, order }))
      .filter(({ voice }) => onEngine(voice, engine) && isSadhguruVoice(voice))
      .map((v) => ({ ...v, fit: hisLanguageFit(v.voice, language) }))
      // One of another language in an earlier dub was a slip, not a choice: it stands with those never used.
      .map((v) => ({ ...v, rank: v.fit < 2 ? used.length : usedRank(used, v.voice), make: hisMake(v.voice, v.fit) }))
      // The account lists its voices by name, so the order alone says nothing.
      .sort((a, b) => a.rank - b.rank || b.fit - a.fit || b.make - a.make || a.order - b.order)[0]?.voice ?? null
  );
};

/**
 * The Sadhguru voice to take in place of `now`, one of his that nobody picked
 * for this dub: the user's own for the language, or the language's when `now`
 * was made for another. Null when `now` can stay.
 */
export const sadhguruVoiceInstead = (now: Voice, voices: Voice[], wish: VoiceWish): Voice | null => {
  const better = sadhguruVoiceFor(voices, wish);
  if (!better || better.voice_id === now.voice_id) return null;
  if (sadhguruVoiceKept(voices, wish)) return better;
  return madeForOtherLanguage(now, wish.language) && !madeForOtherLanguage(better, wish.language) ? better : null;
};

/** The voices other projects have in `language`, the latest project's first: the main voice the user picked, the cast's, the dub's. */
export const voicesUsedIn = (jobs: Pick<BatchJob, 'id' | 'language' | 'cast' | 'syncBaseReport' | 'updatedAt' | 'mainVoicePicked'>[], language: string, exceptId?: string): string[] => [
  ...new Set(
    jobs
      .filter((job) => job.id !== exceptId && job.language === language)
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
      .flatMap((job) => [job.mainVoicePicked, ...Object.values(job.cast || {}).map((c) => c?.voiceId), ...(job.syncBaseReport?.units || []).map((u) => u.voiceId)])
      .filter((id): id is string => Boolean(id))
  ),
];

/** What Auto cast is told of one speaker. */
export interface AutoCastSpeaker {
  name: string;
  heard?: HeardVoice | null;
  /** The gender the user set in the Cast, if any. */
  gender?: SpeakerGender;
  /** Their voice now: their own, or the main voice for the lead; absent when they borrow the lead's. */
  voiceId?: string;
  /** True when this voice stays: Auto cast keeps it (unless it must be Sadhguru's). */
  picked?: boolean;
  /** True when the user chose their voice themself: Auto cast never changes it, Sadhguru's or not. */
  byHand?: boolean;
  /**
   * True when `voiceId` is the main voice the user works with, from their last
   * pick: this is who speaks most. When it is Sadhguru's, a man (or a voice not
   * heard clearly) keeps it unless he was heard as someone else, or someone
   * else here is Sadhguru: the model is often unsure of him in a noisy track.
   */
  usual?: boolean;
}

/** Auto cast's answer: the voice each changed speaker gets, and who it found nothing for. */
export interface AutoCastPlan {
  voices: Record<string, string>;
  sadhguru: string[];
  missing: { name: string; kind: SpeakerKind | 'sadhguru' }[];
  /** `onlyKept`: who has no voice of who they are yet, for the user to pick or to ask Auto cast for. */
  waiting: string[];
}

/**
 * A voice for every speaker by who they are: Sadhguru always gets the
 * Sadhguru voice (the one the user keeps for him first); everyone else a voice of
 * their kind (a man's, a woman's, a child's, a crowd's), all different, from
 * the engine in use, one ElevenLabs is taking away only when there is no
 * other, those of the user's last dubs in the language (`used`)
 * first, then the dub language's own. A speaker the app's memory has a voice
 * for (`remembered`, by name) gets that one. A voice the user picked
 * (`byHand`) is kept, whoever it is on; a speaker of unknown kind is left as
 * they are.
 *
 * `onlyKept`: a new project, with Auto cast not asked for. Nothing is picked
 * for the user; only the voices they keep are put on, Sadhguru's on him, or on
 * the man who speaks most when nobody is surely him, whatever the track is.
 */
export const autoCastPlan = (
  speakers: AutoCastSpeaker[],
  voices: Voice[],
  wish: VoiceWish & { onlyKept?: boolean }
): AutoCastPlan => {
  const { language, engine, used = [], remembered = {}, onlyKept = false } = wish;
  const plan: AutoCastPlan = { voices: {}, sadhguru: [], missing: [], waiting: [] };
  const byId = new Map(voices.map((v) => [v.voice_id, v]));
  const hisKept = sadhguruVoiceKept(voices, wish);
  const sadhguruVoice = sadhguruVoiceFor(voices, wish);
  const isHis = (voice?: Voice) => Boolean(voice && (isSadhguruVoice(voice) || voice.voice_id === hisKept?.voice_id));
  const voiceNow = (s: AutoCastSpeaker) => (s.voiceId ? byId.get(s.voiceId) : undefined);
  /** Known to be him: named or heard so, or given his voice by the user. */
  const him = speakers.filter((s) => speakerIsSadhguru(s.name, s.heard) || (s.byHand && isHis(voiceNow(s))));
  /** Not surely heard, yet taken to be him: nobody else is, and nothing says it is a woman, a child or a crowd. */
  const likelyHim = (s: AutoCastSpeaker): boolean => {
    const kind = s.heard?.kind === 'child' || s.heard?.kind === 'crowd' ? s.heard.kind : s.gender ?? s.heard?.kind ?? null;
    if (s.picked || him.some((other) => other !== s) || (kind && kind !== 'man')) return false;
    // Pitch cannot tell Sadhguru from another man: whoever reads in his voice now is taken to be him.
    if (isHis(voiceNow(s)) && s.heard?.byPitch && kind === 'man') return true;
    if (s.usual && (onlyKept ? isHis(voiceNow(s)) || Boolean(hisKept) : isHis(voiceNow(s)) && (!kind || (s.heard?.sadhguru ?? 0) >= SADHGURU_MAYBE))) return true;
    return kind === 'man' && Boolean(hisKept) && (s.heard?.sadhguru ?? 0) >= SADHGURU_LIKELY;
  };
  // Voices already someone's that stay theirs: no one else gets them.
  const taken = new Set(speakers.filter((s) => s.voiceId && (s.byHand || (s.picked && !speakerIsSadhguru(s.name, s.heard)))).map((s) => s.voiceId!));
  // A voice kept for Sadhguru is nobody else's, whatever it is called.
  if (hisKept) taken.add(hisKept.voice_id);
  const indianDub = Boolean(INDIAN_LANGUAGE_CODES[language]);
  const pick = (kind: SpeakerKind, gender: SpeakerGender | null): Voice | null => {
    const pool = voices
      .map((voice, order) => ({ voice, order }))
      .filter(({ voice }) => onEngine(voice, engine) && !taken.has(voice.voice_id) && !isSadhguruVoice(voice) && voiceKind(voice) === kind);
    const ranked = pool
      .map((v) => {
        // A boy or a girl: worth less than the language, as young voices are alike, but a boy's voice used before is not taken for a girl.
        const sex = kind === 'child' && gender && voiceGender(v.voice) === gender ? 1 : 0;
        const rank = kind === 'child' && gender && !sex ? used.length : usedRank(used, v.voice);
        const indian = indianDub && isIndianVoice(v.voice) ? 1 : 0;
        const plain = kind === 'child' || !PLAYFUL.test(v.voice.name || '') ? 1 : 0;
        return { ...v, sex, rank, plain, indian, lasts: isLastingVoice(v.voice.voice_id) ? 1 : 0, fit: languageScore(v.voice, language) };
      })
      // Children's voices are few and seldom of the dub's own language: an Indian one before one only verified in it.
      .sort((a, b) => b.lasts - a.lasts || a.rank - b.rank || b.plain - a.plain || (kind === 'child' ? b.indian - a.indian : 0) || b.fit - a.fit || b.indian - a.indian || b.sex - a.sex || a.order - b.order);
    return ranked[0]?.voice ?? null;
  };
  for (const s of speakers) {
    if (s.byHand) continue;
    const now = voiceNow(s);
    if (speakerIsSadhguru(s.name, s.heard) || likelyHim(s)) {
      plan.sadhguru.push(s.name);
      if (onlyKept) {
        if (hisKept) {
          if (now !== hisKept) plan.voices[s.name] = hisKept.voice_id;
        } else if (!now || !isHis(now) || madeForOtherLanguage(now, language)) plan.missing.push({ name: s.name, kind: 'sadhguru' });
      } else if (now && isHis(now)) {
        const instead = sadhguruVoiceInstead(now, voices, wish);
        if (instead) plan.voices[s.name] = instead.voice_id;
      } else if (sadhguruVoice) plan.voices[s.name] = sadhguruVoice.voice_id;
      else plan.missing.push({ name: s.name, kind: 'sadhguru' });
      continue;
    }
    if (s.picked) continue;
    // The user said whose voice this is, whatever is heard: used while it is on the account and on this engine.
    const kept = byId.get(remembered[s.name.trim().toLowerCase()] ?? '');
    if (kept && onEngine(kept, engine)) {
      taken.add(kept.voice_id);
      if (s.voiceId !== kept.voice_id) plan.voices[s.name] = kept.voice_id;
      continue;
    }
    // Man or woman as the Cast says wins over what is heard; a child or a crowd is only ever heard.
    const heardKind = s.heard?.kind ?? null;
    const kind: SpeakerKind | null = heardKind === 'child' || heardKind === 'crowd' ? heardKind : s.gender ?? heardKind;
    if (onlyKept) {
      if (!now || (kind && (isHis(now) || voiceKind(now) !== kind))) plan.waiting.push(s.name);
      continue;
    }
    if (!kind) continue;
    const gender = s.gender ?? s.heard?.voice ?? null;
    // A voice they already have that is of their kind (the main voice on the lead) stays.
    if (now && !isSadhguruVoice(now) && voiceKind(now) === kind && !taken.has(now.voice_id)) {
      taken.add(now.voice_id);
      continue;
    }
    const voice = pick(kind, gender);
    if (!voice) {
      plan.missing.push({ name: s.name, kind });
      continue;
    }
    taken.add(voice.voice_id);
    plan.voices[s.name] = voice.voice_id;
  }
  return plan;
};

/**
 * Up to `count` voices for a speaker of `gender`: from the engine in use,
 * labelled that gender, not the main voice and not another speaker's (they
 * would sound alike). The dub language's own voices first, then Indian voices
 * for an Indian language, then the library's order.
 */
export const suggestSpeakerVoices = (
  voices: Voice[],
  gender: SpeakerGender,
  { language, engine, taken, count = 3 }: { language: string; engine: 'elevenlabs' | 'cartesia'; taken: Iterable<string>; count?: number }
): Voice[] => {
  const skip = new Set(taken);
  const indianDub = Boolean(INDIAN_LANGUAGE_CODES[language]);
  return voices
    .map((voice, order) => ({ voice, order }))
    .filter(({ voice }) => (engine === 'cartesia' ? voice.provider === 'cartesia' : voice.provider !== 'cartesia'))
    .filter(({ voice }) => !skip.has(voice.voice_id) && !isSadhguruVoice(voice) && voiceKind(voice) === gender)
    .map((v) => ({ ...v, lasts: isLastingVoice(v.voice.voice_id) ? 1 : 0, fit: languageFit(v.voice, language), indian: indianDub && isIndianVoice(v.voice) ? 1 : 0 }))
    .sort((a, b) => b.lasts - a.lasts || b.fit - a.fit || b.indian - a.indian || a.order - b.order)
    .slice(0, count)
    .map(({ voice }) => voice);
};

/**
 * One voice each for speakers who have none yet, all different from each
 * other and from `taken`: from the engine in use, the user's `prefer` voices
 * first, then the dub language's own voices, then the library's order. It
 * knows nothing of who the speakers are (no gender is guessed); it only keeps
 * them from sounding alike until the user picks.
 */
export const pickDistinctVoices = (
  voices: Voice[],
  count: number,
  { language, engine, taken, prefer = [] }: { language: string; engine: 'elevenlabs' | 'cartesia'; taken: Iterable<string>; prefer?: string[] }
): Voice[] => {
  const skip = new Set(taken);
  const indianDub = Boolean(INDIAN_LANGUAGE_CODES[language]);
  const preferred = new Map(prefer.map((id, i) => [id, i]));
  const seenNames = new Set<string>();
  return voices
    .map((voice, order) => ({ voice, order }))
    .filter(({ voice }) => (engine === 'cartesia' ? voice.provider === 'cartesia' : voice.provider !== 'cartesia'))
    .filter(({ voice }) => !skip.has(voice.voice_id))
    .map((v) => ({ ...v, lasts: isLastingVoice(v.voice.voice_id) ? 1 : 0, pref: preferred.get(v.voice.voice_id) ?? Infinity, fit: languageFit(v.voice, language), indian: indianDub && isIndianVoice(v.voice) ? 1 : 0 }))
    .sort((a, b) => b.lasts - a.lasts || a.pref - b.pref || b.fit - a.fit || b.indian - a.indian || a.order - b.order)
    // The same voice listed twice (a copy in the user's library) would sound alike.
    .filter(({ voice }) => {
      const name = (voice.name || '').trim().toLowerCase();
      if (name && seenNames.has(name)) return false;
      seenNames.add(name);
      return true;
    })
    .slice(0, Math.max(0, count))
    .map(({ voice }) => voice);
};

/** Who has no voice when a dub is about to start. */
export interface VoicesNeeded {
  /** Who speaks most, when the main voice is another of Sadhguru's than the one the user keeps for him (`his`): that one is put on. */
  lead: string | null;
  /** Everyone the user has to pick a voice for, or press Auto cast: the dub does not start before that. */
  waiting: string[];
}
/**
 * Who still needs a voice when a dub is about to start. The lead speaks in the
 * main voice, and waits when that was never meant for them (`mainVoiceWaits`),
 * or is a Sadhguru voice of another language that nobody picked here. The
 * others wait with no voice of their own, or one Auto cast gave for another dub
 * language; not when the user handed them back to the main voice, nor, in a
 * project dubbed before, when they are in that dub.
 */
export const needVoices = (
  job: Pick<BatchJob, 'segments' | 'cast' | 'speakerProfiles' | 'syncBank' | 'mainVoicePicked' | 'mainVoiceWaits'>,
  { mainVoice, language, his }: { mainVoice?: Voice | null; language: string; his?: Voice | null }
): VoicesNeeded => {
  const all = listSpeakers(job.segments).sort((a, b) => b.share - a.share);
  const voiced = new Set((job.syncBank?.lines ?? []).map((line) => line.speaker));
  const own = (name: string): SpeakerVoice | undefined => job.cast?.[name];
  const profile = (name: string): SpeakerProfile | undefined => job.speakerProfiles?.[name];
  const first = all[0]?.name;
  const need: VoicesNeeded = { lead: null, waiting: [] };
  if (first && !own(first)?.voiceId && !job.syncBank && !(mainVoice && mainVoice.voice_id === job.mainVoicePicked)) {
    const sadhgurus = Boolean(mainVoice && isSadhguruVoice(mainVoice));
    if (job.mainVoiceWaits) need.waiting.push(first);
    else if (sadhgurus && his) need.lead = his.voice_id !== mainVoice!.voice_id ? first : null;
    else if (sadhgurus && madeForOtherLanguage(mainVoice!, language)) need.waiting.push(first);
  }
  for (const { name } of all.slice(1)) {
    const voice = own(name);
    if (voice?.voiceId ? Boolean(voice.auto) && voice.auto !== language : !profile(name)?.likeMain && !voiced.has(name)) need.waiting.push(name);
  }
  return need;
};

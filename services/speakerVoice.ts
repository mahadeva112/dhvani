import type { AudioSegment, SpeakerGender } from '../types';
import type { Voice } from './elevenLabsService';
import { apiUpload } from './apiClient.ts';
import { audioBufferToWav, readRange } from './audioService.ts';
import type { WaveAudio } from './waveform.ts';
import { INDIAN_LANGUAGE_CODES, isIndianVoice, languageFit } from './indianVoices.ts';
import { speakerOf } from './speakers.ts';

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
}

/** A heard "this is Sadhguru" below this is not acted on. */
export const SADHGURU_SURE_ENOUGH = 0.8;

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

/** The ranges joined into one small mono WAV. */
const clipOf = async (audio: WaveAudio, ranges: { start: number; end: number }[]): Promise<Blob> => {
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
  return audioBufferToWav(await context.startRendering());
};

/** Hears `speaker` in the original, or null when they have no line long enough to judge. */
export const hearSpeakerVoice = async (
  buffer: WaveAudio,
  segments: AudioSegment[],
  speaker: string,
  signal?: AbortSignal
): Promise<HeardVoice | null> => {
  const ranges = speakerClipRanges(segments, speaker);
  if (!ranges.length) return null;
  const form = new FormData();
  form.append('file', await clipOf(buffer, ranges), 'speaker.wav');
  const heard = await apiUpload<HeardVoice>('/gemini/speaker-voice', form, { signal });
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
const CHILD = /\b(child|children|kid|kids|boy|girl|toddler|teen|teenager)\b/i;
const CROWD = /\b(crowd|chorus|choir|group|audience|ensemble|people)\b/i;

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
export const voiceKind = (voice: Pick<Voice, 'name' | 'labels'>): SpeakerKind | null => {
  const l = voice.labels || {};
  const words = [voice.name, l.description, l.descriptive, l.use_case, l.age].filter(Boolean).join(' ');
  if (CROWD.test(words)) return 'crowd';
  if (CHILD.test(words) || /child|kid/i.test(String(l.age || ''))) return 'child';
  return voiceGender(voice);
};

type Engine = 'elevenlabs' | 'cartesia';
const onEngine = (voice: Voice, engine: Engine) => (engine === 'cartesia' ? voice.provider === 'cartesia' : voice.provider !== 'cartesia');
/** The dub language's own voices first: named for it, then labelled or verified in it. */
const languageScore = (voice: Voice, language: string) =>
  (language && new RegExp(`\\b${language.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(voice.name || '') ? 3 : 0) + languageFit(voice, language);

/** The Sadhguru voice for a dub: the one named for the dub language first, else the first on the account. */
export const sadhguruVoiceFor = (voices: Voice[], { language, engine }: { language: string; engine: Engine }): Voice | null =>
  voices
    .map((voice, order) => ({ voice, order }))
    .filter(({ voice }) => onEngine(voice, engine) && isSadhguruVoice(voice))
    .sort((a, b) => languageScore(b.voice, language) - languageScore(a.voice, language) || a.order - b.order)[0]?.voice ?? null;

/** What Auto cast is told of one speaker. */
export interface AutoCastSpeaker {
  name: string;
  heard?: HeardVoice | null;
  /** The gender the user set in the Cast, if any. */
  gender?: SpeakerGender;
  /** Their voice now: their own, or the main voice for the lead; absent when they borrow the lead's. */
  voiceId?: string;
  /** True when the user picked this voice for them; Auto cast keeps it (unless it must be Sadhguru's). */
  picked?: boolean;
}

/** Auto cast's answer: the voice each changed speaker gets, and who it found nothing for. */
export interface AutoCastPlan {
  voices: Record<string, string>;
  sadhguru: string[];
  missing: { name: string; kind: SpeakerKind | 'sadhguru' }[];
}

/**
 * A voice for every speaker by who they are: Sadhguru always gets the
 * Sadhguru voice (the dub language's own first); everyone else a voice of
 * their kind (a man's, a woman's, a child's, a crowd's), all different, from
 * the engine in use, the dub language's voices first. A voice the user picked
 * is kept; a speaker of unknown kind is left as they are.
 */
export const autoCastPlan = (
  speakers: AutoCastSpeaker[],
  voices: Voice[],
  { language, engine }: { language: string; engine: Engine }
): AutoCastPlan => {
  const plan: AutoCastPlan = { voices: {}, sadhguru: [], missing: [] };
  const byId = new Map(voices.map((v) => [v.voice_id, v]));
  const sadhguruVoice = sadhguruVoiceFor(voices, { language, engine });
  // Voices already someone's that stay theirs: no one else gets them.
  const taken = new Set(speakers.filter((s) => s.picked && s.voiceId && !speakerIsSadhguru(s.name, s.heard)).map((s) => s.voiceId!));
  const indianDub = Boolean(INDIAN_LANGUAGE_CODES[language]);
  const pick = (kind: SpeakerKind, gender: SpeakerGender | null): Voice | null => {
    const pool = voices
      .map((voice, order) => ({ voice, order }))
      .filter(({ voice }) => onEngine(voice, engine) && !taken.has(voice.voice_id) && !isSadhguruVoice(voice) && voiceKind(voice) === kind);
    const ranked = pool
      .map((v) => ({ ...v, sex: kind === 'child' && gender && voiceGender(v.voice) === gender ? 1 : 0, fit: languageScore(v.voice, language), indian: indianDub && isIndianVoice(v.voice) ? 1 : 0 }))
      .sort((a, b) => b.sex - a.sex || b.fit - a.fit || b.indian - a.indian || a.order - b.order);
    return ranked[0]?.voice ?? null;
  };
  for (const s of speakers) {
    if (speakerIsSadhguru(s.name, s.heard)) {
      plan.sadhguru.push(s.name);
      const now = s.voiceId ? byId.get(s.voiceId) : undefined;
      if (now && isSadhguruVoice(now)) continue;
      if (sadhguruVoice) plan.voices[s.name] = sadhguruVoice.voice_id;
      else plan.missing.push({ name: s.name, kind: 'sadhguru' });
      continue;
    }
    if (s.picked) continue;
    const kind: SpeakerKind | null = s.heard?.kind ?? s.gender ?? null;
    if (!kind) continue;
    const gender = s.gender ?? s.heard?.voice ?? null;
    const now = s.voiceId ? byId.get(s.voiceId) : undefined;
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
    .map((v) => ({ ...v, fit: languageFit(v.voice, language), indian: indianDub && isIndianVoice(v.voice) ? 1 : 0 }))
    .sort((a, b) => b.fit - a.fit || b.indian - a.indian || a.order - b.order)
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
    .map((v) => ({ ...v, pref: preferred.get(v.voice.voice_id) ?? Infinity, fit: languageFit(v.voice, language), indian: indianDub && isIndianVoice(v.voice) ? 1 : 0 }))
    .sort((a, b) => a.pref - b.pref || b.fit - a.fit || b.indian - a.indian || a.order - b.order)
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

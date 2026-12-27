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

/** The Sadhguru voice for a dub: named for the dub language first, of those the one last used, else the first on the account. */
export const sadhguruVoiceFor = (voices: Voice[], { language, engine, used = [] }: { language: string; engine: Engine; used?: string[] }): Voice | null =>
  voices
    .map((voice, order) => ({ voice, order }))
    .filter(({ voice }) => onEngine(voice, engine) && isSadhguruVoice(voice))
    .sort((a, b) => languageScore(b.voice, language) - languageScore(a.voice, language) || usedRank(used, a.voice) - usedRank(used, b.voice) || a.order - b.order)[0]?.voice ?? null;

/** The voices other projects were dubbed with in `language`, the latest project's first. */
export const voicesUsedIn = (jobs: Pick<BatchJob, 'id' | 'language' | 'cast' | 'syncBaseReport' | 'updatedAt'>[], language: string, exceptId?: string): string[] => [
  ...new Set(
    jobs
      .filter((job) => job.id !== exceptId && job.language === language)
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
      .flatMap((job) => [...Object.values(job.cast || {}).map((c) => c?.voiceId), ...(job.syncBaseReport?.units || []).map((u) => u.voiceId)])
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
 * the engine in use, one ElevenLabs is taking away only when there is no
 * other, those of the user's last dubs in the language (`used`)
 * first, then the dub language's own. A speaker the app's memory has a voice
 * for (`remembered`, by name) gets that one. A voice the user picked
 * (`byHand`) is kept, whoever it is on; a speaker of unknown kind is left as
 * they are.
 */
export const autoCastPlan = (
  speakers: AutoCastSpeaker[],
  voices: Voice[],
  { language, engine, used = [], remembered = {} }: { language: string; engine: Engine; used?: string[]; remembered?: Record<string, string> }
): AutoCastPlan => {
  const plan: AutoCastPlan = { voices: {}, sadhguru: [], missing: [] };
  const byId = new Map(voices.map((v) => [v.voice_id, v]));
  const sadhguruVoice = sadhguruVoiceFor(voices, { language, engine, used });
  // Voices already someone's that stay theirs: no one else gets them.
  const taken = new Set(speakers.filter((s) => s.voiceId && (s.byHand || (s.picked && !speakerIsSadhguru(s.name, s.heard)))).map((s) => s.voiceId!));
  const indianDub = Boolean(INDIAN_LANGUAGE_CODES[language]);
  const pick = (kind: SpeakerKind, gender: SpeakerGender | null): Voice | null => {
    const pool = voices
      .map((voice, order) => ({ voice, order }))
      .filter(({ voice }) => onEngine(voice, engine) && !taken.has(voice.voice_id) && !isSadhguruVoice(voice) && voiceKind(voice) === kind);
    const ranked = pool
      .map((v) => ({ ...v, lasts: isLastingVoice(v.voice.voice_id) ? 1 : 0, sex: kind === 'child' && gender && voiceGender(v.voice) === gender ? 1 : 0, fit: languageScore(v.voice, language), indian: indianDub && isIndianVoice(v.voice) ? 1 : 0 }))
      .sort((a, b) => b.lasts - a.lasts || b.sex - a.sex || usedRank(used, a.voice) - usedRank(used, b.voice) || b.fit - a.fit || b.indian - a.indian || a.order - b.order);
    return ranked[0]?.voice ?? null;
  };
  for (const s of speakers) {
    if (s.byHand) continue;
    const now = s.voiceId ? byId.get(s.voiceId) : undefined;
    // Pitch cannot tell Sadhguru from another man: whoever reads in his voice now is taken to be him.
    const stillSadhguru = Boolean(s.heard?.byPitch && s.heard.kind === 'man' && now && isSadhguruVoice(now));
    if (speakerIsSadhguru(s.name, s.heard) || stillSadhguru) {
      plan.sadhguru.push(s.name);
      if (now && isSadhguruVoice(now) && (!madeForOtherLanguage(now, language) || !sadhguruVoice || madeForOtherLanguage(sadhguruVoice, language))) continue;
      if (sadhguruVoice) plan.voices[s.name] = sadhguruVoice.voice_id;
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

/**
 * Who still needs a voice when a dub is about to start: `speakers` with none of
 * their own (or one Dhvani picked for another dub language), and `lead` when the
 * main voice is a Sadhguru voice made for another language that the user did not
 * pick in this project. The lead speaks in the main voice; so do speakers the user handed back to it, and, in a project
 * dubbed before, those already in that dub.
 */
export const needVoices = (
  job: Pick<BatchJob, 'segments' | 'cast' | 'speakerProfiles' | 'syncBank' | 'mainVoicePicked'>,
  { mainVoice, language }: { mainVoice?: Voice | null; language: string }
): { lead: string | null; speakers: string[] } => {
  const all = listSpeakers(job.segments).sort((a, b) => b.share - a.share);
  const lead = all[0]?.name ?? null;
  const voiced = new Set((job.syncBank?.lines ?? []).map((line) => line.speaker));
  const own = (name: string): SpeakerVoice | undefined => job.cast?.[name];
  const profile = (name: string): SpeakerProfile | undefined => job.speakerProfiles?.[name];
  return {
    lead: lead && !own(lead)?.voiceId && !job.syncBank && mainVoice && mainVoice.voice_id !== job.mainVoicePicked && isSadhguruVoice(mainVoice) && madeForOtherLanguage(mainVoice, language) ? lead : null,
    speakers: all
      .slice(1)
      .map((s) => s.name)
      .filter((name) => {
        const voice = own(name);
        if (voice?.voiceId) return Boolean(voice.auto) && voice.auto !== language;
        return !profile(name)?.likeMain && !voiced.has(name);
      }),
  };
};

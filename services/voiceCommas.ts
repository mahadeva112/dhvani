import type { AudioSegment, DubLines } from '../types';
import type { SyncJoinSettings, SyncPreview, SyncPreviewUnit, SyncReport } from './syncService.ts';
import type { VoiceNow } from './realLengths.ts';
import { ALLOWED_OVERFLOW, TIGHT_SHARE, isShortSpeech } from './fitThresholds.ts';
import { timeLine, type LinePauses } from './speechTiming.ts';
import { COMMA_SECONDS, cleanCommas, lineCommas, planCueCommas, withVoiceCommas as putCommas } from '../server/lib/voiceCommas.js';

/**
 * Voice commas: a line the voice would read well short of the original is
 * given commas only the voice hears, before anything is voiced, so it stops
 * where the original does and Sync can spread it over the original's time.
 * Where they go is worked out in server/lib/voiceCommas.js, without a model
 * and without a wait; Review shows them on the open line, and Sync sends the
 * same ones. The script, the subtitles and the exports never have them.
 *
 * Whose they are, line by line: the user's own (AudioSegment.voiceCommas),
 * else what the line was voiced with in the last Sync while neither its words
 * nor its voice changed, so Sync again never voices a line anew for a comma
 * nobody asked for; else the app's.
 */

export { COMMA_SECONDS };
/** By cue id, the letters of the cue said before each comma; cues with none are left out. */
export type CueCommas = Map<string, number[]>;

/** `text` as the voice reads it, with a comma at each of `at`. */
export const withVoiceCommas = putCommas as (text: string, at: number[] | null | undefined) => string;

/** How fast whoever says a line speaks: syllables a second, and their pauses once learned (voicePace.ts). */
export interface CommaPace {
  rate: number;
  pauses?: LinePauses;
}

export interface CommaInputs {
  segments: AudioSegment[];
  join: SyncJoinSettings;
  language: string;
  /** The app puts commas in by itself (Sync settings, Commas before the dub). */
  auto: boolean;
  paceOf: (speaker?: string | null) => CommaPace | null;
  /** The last Sync, as Sync placed it. */
  report?: Pick<SyncReport, 'units' | 'readAs'> | null;
  /** What the last one continuous read says, when its lines are cut from it again. */
  dubCues?: DubLines['cues'] | null;
  voiceOf?: (speaker?: string | null) => VoiceNow;
  /** Everything is voiced anew: what was voiced before doesn't count. */
  fresh?: boolean;
  /** Nothing may be voiced: every line keeps what it was voiced with, the user's own changes too. */
  asVoiced?: boolean;
}

const dubText = (seg: AudioSegment) => String(seg.textTarget || seg.targetText || '').trim();

/** The commas the user set on a cue, while it still says the same; null when they set none. */
export const ownCommas = (seg: AudioSegment): number[] | null => {
  const own = seg.voiceCommas;
  return own && own.text === dubText(seg) ? cleanCommas(own.at, own.text) : null;
};

// How long a voice takes over a line, kept: typing in one line times no other one again.
const timed = new Map<string, number>();
const MAX_TIMED = 20000;
const paceNames = new WeakMap<object, number>();
let paceCount = 0;
const readSeconds = (text: string, pace: CommaPace) => {
  let name = 0;
  if (pace.pauses) {
    name = paceNames.get(pace.pauses) ?? ++paceCount;
    paceNames.set(pace.pauses, name);
  }
  const key = `${name}|${pace.rate}|${text}`;
  const known = timed.get(key);
  if (known !== undefined) return known;
  if (timed.size > MAX_TIMED) timed.clear();
  const { seconds } = timeLine(text, pace.rate, pace.pauses);
  timed.set(key, seconds);
  return seconds;
};

type Unit = Pick<SyncPreviewUnit, 'text' | 'cueIds' | 'speaker' | 'srcStart' | 'srcEnd'>;

/** What each cue was voiced with last, while its line says the same in the same voice; cues not voiced are left out. */
const voicedCommas = ({ segments, report, dubCues, voiceOf, asVoiced }: CommaInputs): CueCommas => {
  const out: CueCommas = new Map();
  const byId = new Map(segments.map((seg) => [String(seg.id), seg]));
  for (const cue of dubCues || []) {
    const seg = byId.get(String(cue.id));
    if (seg && dubText(seg) === cue.text.trim()) out.set(String(cue.id), cleanCommas(cue.commas, cue.text));
  }
  for (const unit of report?.units || []) {
    if (unit.silent) continue;
    const cues = unit.cueIds.map((id) => byId.get(String(id)));
    if (cues.some((cue) => !cue) || cues.map((cue) => dubText(cue!)).filter(Boolean).join(' ') !== unit.text.trim()) continue;
    const now = asVoiced ? null : voiceOf?.(unit.speaker);
    if (now && unit.voiceId && now.voiceId && unit.voiceId !== now.voiceId) continue;
    const readAs = unit.voiceId ? report?.readAs?.[unit.voiceId] : undefined;
    if (now && readAs && now.readAs && readAs !== now.readAs) continue;
    let before = 0;
    for (const cue of cues as AudioSegment[]) {
      const letters = lettersOf(dubText(cue));
      out.set(String(cue.id), (unit.voiceCommas || []).filter((n) => n > before && n <= before + letters).map((n) => n - before));
      before += letters;
    }
  }
  return out;
};
const lettersOf = (text: string) => text.normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '').length;

/** The commas each cue is voiced with: the user's, else those it was voiced with, else the app's. */
export const voiceCommasOf = (inputs: CommaInputs): CueCommas => {
  const { segments, join, language, auto, paceOf, fresh, asVoiced } = inputs;
  const voiced: CueCommas = fresh ? new Map() : voicedCommas(inputs);
  const plan = planCueCommas as unknown as (options: {
    segments: AudioSegment[];
    join: SyncJoinSettings;
    language: string;
    readOf: (unit: Unit) => number | null;
    keep: (unit: Unit, cues: AudioSegment[]) => number[] | undefined;
  }) => CueCommas;
  const out = plan({
    segments,
    join,
    language,
    readOf: (unit) => {
      const pace = auto && !asVoiced ? paceOf(unit.speaker) : null;
      return pace && pace.rate > 0 ? readSeconds(unit.text, pace) : null;
    },
    // A line whose every cue was voiced as it stands keeps its commas, or none.
    keep: (_unit, cues) => (cues.every((cue) => voiced.has(String(cue.id))) ? lineCommas(cues.map((cue) => ({ ...cue, voiceCommas: voiced.get(String(cue.id)) }))) : undefined),
  });
  if (asVoiced) return out;
  for (const seg of segments) {
    const own = ownCommas(seg);
    if (!own) continue;
    if (own.length) out.set(String(seg.id), own);
    else out.delete(String(seg.id));
  }
  return out;
};

/** The app's own choice for every cue, whatever the user set or the last Sync used: what Auto puts back. */
export const autoCommasOf = (inputs: Omit<CommaInputs, 'auto' | 'fresh' | 'asVoiced' | 'report' | 'dubCues'>): CueCommas =>
  voiceCommasOf({ ...inputs, segments: inputs.segments.map((seg) => (seg.voiceCommas ? { ...seg, voiceCommas: undefined } : seg)), auto: true, fresh: true });

/** A line's commas from its cues', as letters of the whole line; one after its last word is left out. */
export const unitCommas = (cueIds: (string | number)[], byId: Map<string, AudioSegment>, commas: CueCommas): number[] => {
  if (!cueIds.some((id) => commas.has(String(id)))) return [];
  return lineCommas(cueIds.map((id) => byId.get(String(id))).filter(Boolean).map((cue) => ({ ...cue, voiceCommas: commas.get(String(cue!.id)) })));
};

/**
 * The preview with each line's commas (`voiceCommas`, and `spokenText`, the
 * line as the voice reads it), and as much longer as they make it. The Expert
 * estimate times `spokenText` itself afterwards.
 */
export const withCommasIn = (preview: SyncPreview | null, segments: AudioSegment[], commas: CueCommas): SyncPreview | null => {
  if (!preview || commas.size === 0) return preview;
  const byId = new Map(segments.map((seg) => [String(seg.id), seg]));
  const allowed = ALLOWED_OVERFLOW[preview.precision] ?? ALLOWED_OVERFLOW.phrase;
  const share = preview.placedShare > 0 ? preview.placedShare : 1;
  let changed = false;
  const units = preview.units.map((unit): SyncPreviewUnit => {
    const at = unitCommas(unit.cueIds, byId, commas);
    if (!at.length) return unit;
    changed = true;
    const read = unit.read + at.length * COMMA_SECONDS;
    const estimate = read * share;
    const overflow = estimate - unit.slot;
    const short = isShortSpeech(estimate, unit.spoken);
    const status = overflow > allowed ? 'long' : estimate > unit.slot * TIGHT_SHARE ? 'tight' : short ? 'short' : 'fits';
    return {
      ...unit,
      voiceCommas: at,
      spokenText: withVoiceCommas(unit.text, at),
      read,
      estimate,
      overflow: Math.max(0, overflow),
      underflow: status === 'short' ? Math.max(0, unit.spoken - estimate) : 0,
      status,
    };
  });
  if (!changed) return preview;
  const count = (status: SyncPreviewUnit['status']) => units.filter((u) => u.status === status).length;
  return {
    ...preview,
    units,
    summary: {
      ...preview.summary,
      fits: count('fits') + count('short'),
      tight: count('tight'),
      long: count('long'),
      short: count('short'),
      maxOverflow: units.reduce((max, u) => (u.status === 'long' ? Math.max(max, u.overflow) : max), 0),
    },
  };
};

/** One gap between two words of a cue, for the Voice commas card. */
export interface CommaGap {
  word: string;
  /** Letters of the cue said through this word. */
  letters: number;
  /** The script has a mark here: the voice stops by itself, and nothing can be put. */
  marked: boolean;
}

/** A cue's words, each with the place after it. */
export const commaGapsOf = (text: string): CommaGap[] => {
  let letters = 0;
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      letters += lettersOf(word);
      return { word, letters, marked: lettersOf(word) === 0 || /[,;:.!?।॥|…،؛؟—–-]["'”’»)\]]*$/u.test(word) };
    });
};
